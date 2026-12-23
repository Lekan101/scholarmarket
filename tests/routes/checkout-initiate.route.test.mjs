/**
 * Route tests for POST /api/checkout/initiate.
 *
 * Kept apart from checkout.route.test.mjs so they import only the initiate
 * route and run on their own.
 */
import assert from "node:assert/strict";
import { existsSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { beforeEach, describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const stub = (code) => `data:text/javascript,${encodeURIComponent(code.trim())}`;

const modules = {
  "next/server": stub(`
    export const NextResponse = {
      json(body, init = {}) {
        return new Response(JSON.stringify(body), {
          status: init.status ?? 200,
          headers: { "content-type": "application/json" },
        });
      },
    };
  `),
  "@/lib/api/auth": stub(`
    export async function getUserFromCookie() {
      return globalThis.__checkoutTest.user ?? null;
    }
  `),
  "@/lib/mongodb": stub(`
    export async function getDb() {
      return globalThis.__checkoutTest.db;
    }
    export default { db: () => globalThis.__checkoutTest.db };
  `),
  "@/lib/checkout/taxEstimator": stub(`
    export async function applyTaxToCheckout(input) {
      return globalThis.__checkoutTest.applyTax(input);
    }
  `),
  "@/lib/checkout/discountVerifier": stub(`
    export async function findMaterial(id) {
      return globalThis.__checkoutTest.findMaterial(id);
    }
    export async function verifyDiscount(code, materialId) {
      return globalThis.__checkoutTest.verifyDiscount(code, materialId);
    }
  `),
  "@/lib/stellar/horizonClient": stub(`
    export async function checkBuyerTrustline(...args) {
      return globalThis.__checkoutTest.checkBuyerTrustline(...args);
    }
  `),
  "@/lib/stellar/checkoutService": stub(`
    export function verifyWalletAddressMatch(input) {
      return globalThis.__checkoutTest.verifyWalletAddressMatch(input);
    }
  `),
  "@/lib/logger": stub(`
    const logger = {
      warn() {},
      error() {},
      info() {},
      child() { return logger; },
    };
    export function withRequestLogger(handler) { return handler; }
    export { logger };
    export default logger;
  `),
  "@/lib/api/audit": stub(`
    export function auditLog(entry) {
      globalThis.__checkoutTest.audits.push(entry);
    }
  `),
};

const srcRoot = path.resolve("src");

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.prototype.hasOwnProperty.call(modules, specifier)) {
      return { url: modules[specifier], shortCircuit: true };
    }
    if (specifier === "./audit" && context.parentURL?.includes("/src/lib/api/hardening.js")) {
      return { url: modules["@/lib/api/audit"], shortCircuit: true };
    }
    if (specifier === "../mongodb.js" && context.parentURL?.includes("/src/lib/checkout/refundVerifier.js")) {
      return { url: modules["@/lib/mongodb"], shortCircuit: true };
    }
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      const candidates = [specifier, `${specifier}.js`, path.join(specifier, "index.js")];
      for (const candidate of candidates) {
        const absolute = path.resolve(parentDir, candidate);
        if (existsSync(absolute) && statSync(absolute).isFile()) {
          return { url: pathToFileURL(absolute).href, shortCircuit: true };
        }
      }
    }
    if (specifier.startsWith("@/")) {
      const relative = specifier.slice(2);
      const candidates = [relative, `${relative}.js`, path.join(relative, "index.js")];
      for (const candidate of candidates) {
        const absolute = path.join(srcRoot, candidate);
        if (existsSync(absolute) && statSync(absolute).isFile()) {
          return { url: pathToFileURL(absolute).href, shortCircuit: true };
        }
      }
    }
    return nextResolve(specifier, context);
  },
});

const initiateRoute = await import("../../src/app/api/checkout/initiate/route.js");

function createDb(state) {
  return {
    collection(name) {
      return {
        async insertOne(doc) {
          const entry = { name, doc };
          state.inserted.push(entry);
          return { insertedId: `inserted-${state.inserted.length}` };
        },
        async findOne(query) {
          if (name === "promo_codes") {
            state.promoQuery = query;
            return state.promo;
          }
          if (name === "purchases") {
            state.purchaseQuery = query;
            return state.purchase;
          }
          return null;
        },
      };
    },
  };
}

function makeRequest(path, { method = "POST", body, headers = {} } = {}) {
  const init = {
    method,
    headers: { "content-type": "application/json", ...headers },
  };
  if (body !== undefined) {
    init.body = typeof body === "string" ? body : JSON.stringify(body);
  }
  return new Request(`http://localhost${path}`, init);
}

async function jsonOf(response) {
  return response.json();
}

beforeEach(() => {
  const state = {
    user: { sub: "user-1", walletAddress: "GABC" },
    audits: [],
    inserted: [],
    trustlineCalls: [],
    taxCalls: [],
    promo: null,
    purchase: null,
    promoQuery: null,
    purchaseQuery: null,
  };
  state.db = createDb(state);
  state.findMaterial = async () => ({ price: 20 });
  state.verifyDiscount = async () => ({ valid: false });
  state.checkBuyerTrustline = async (...args) => {
    state.trustlineCalls.push(args);
    return { hasTrustline: true };
  };
  state.applyTax = async (input) => {
    state.taxCalls.push(input);
    return {
      taxAmount: 1,
      taxRateBps: 500,
      totalAmount: input.amount + 1,
      geolocation: { country: input.buyerCountry || "US" },
    };
  };
  state.verifyWalletAddressMatch = ({ sessionAddress, payloadAddress }) => {
    const valid = sessionAddress.trim().toUpperCase() === payloadAddress.trim().toUpperCase();
    return {
      valid,
      reason: valid ? undefined : "address mismatch",
      warnings: valid ? 0 : 1,
      clearSession: false,
    };
  };
  globalThis.__checkoutTest = state;
});

describe("POST /api/checkout/initiate: tax location", () => {
    it("derives the tax location from the trusted proxy hop, not the body", async () => {
      globalThis.__checkoutTest.applyTax = async (input) => {
        globalThis.__checkoutTest.taxCalls.push(input);
        return {
          taxAmount: 1.5,
          taxRateBps: 750,
          totalAmount: input.amount + 1.5,
          geolocation: { countryCode: input.buyerIp === "203.0.113.7" ? "DE" : "XX" },
        };
      };

      const response = await initiateRoute.POST(
        makeRequest("/api/checkout/initiate", {
          body: {
            materialId: "m1",
            amount: 20,
            asset: "USDC",
            buyerIp: "1.1.1.1",
            buyerCountry: "ae",
          },
          headers: {
            "x-forwarded-for": "8.8.8.8, 203.0.113.7",
            "x-real-ip": "8.8.4.4",
          },
        })
      );

      assert.equal(response.status, 201);
      const taxInput = globalThis.__checkoutTest.taxCalls[0];
      assert.equal(taxInput.buyerIp, "203.0.113.7");
      assert.equal(taxInput.buyerCountry, undefined);

      const intent = globalThis.__checkoutTest.inserted[0].doc;
      assert.equal(intent.claimedCountry, "AE");
      assert.equal(intent.derivedCountry, "DE");
      assert.equal(intent.countryMismatch, true);
      assert.equal(intent.taxRateBps, 750);
    });

    it("does not let a spoofed X-Forwarded-For alone pick the jurisdiction", async () => {
      const response = await initiateRoute.POST(
        makeRequest("/api/checkout/initiate", {
          body: { materialId: "m1", amount: 20, asset: "USDC" },
          headers: { "x-forwarded-for": "1.1.1.1, 2.2.2.2, 203.0.113.7" },
        })
      );

      assert.equal(response.status, 201);
      assert.equal(globalThis.__checkoutTest.taxCalls[0].buyerIp, "203.0.113.7");
    });

    it("records no mismatch when the claimed country matches the derived one", async () => {
      globalThis.__checkoutTest.applyTax = async (input) => {
        globalThis.__checkoutTest.taxCalls.push(input);
        return { taxAmount: 0, taxRateBps: 0, totalAmount: input.amount, geolocation: { countryCode: "ng" } };
      };

      const response = await initiateRoute.POST(
        makeRequest("/api/checkout/initiate", {
          body: { materialId: "m1", amount: 20, asset: "USDC", buyerCountry: "NG" },
          headers: { "x-forwarded-for": "203.0.113.7" },
        })
      );

      assert.equal(response.status, 201);
      const intent = globalThis.__checkoutTest.inserted[0].doc;
      assert.equal(intent.claimedCountry, "NG");
      assert.equal(intent.derivedCountry, "NG");
      assert.equal(intent.countryMismatch, false);
    });

    it("passes no IP to the tax estimator when the request bypassed the proxy chain", async () => {
      const response = await initiateRoute.POST(
        makeRequest("/api/checkout/initiate", {
          body: { materialId: "m1", amount: 20, asset: "USDC", buyerIp: "1.1.1.1" },
          headers: { "x-real-ip": "1.1.1.1" },
        })
      );

      assert.equal(response.status, 201);
      assert.equal(globalThis.__checkoutTest.taxCalls[0].buyerIp, null);
    });
});

describe("POST /api/checkout/initiate: stroop amounts", () => {
  const discountCases = [
    { price: 9, percent: 10, discount: "0.9000000", final: "8.1000000" },
    { price: 20, percent: 0, discount: "0.0000000", final: "20.0000000" },
    { price: 20, percent: 15, discount: "3.0000000", final: "17.0000000" },
    { price: 10, percent: 33.33, discount: "3.3330000", final: "6.6670000" },
    { price: 20, percent: 100, discount: "20.0000000", final: "0.0000000" },
  ];

  for (const { price, percent, discount, final } of discountCases) {
    it(`stores exact 7-decimal amounts for ${percent}% off ${price}`, async () => {
      globalThis.__checkoutTest.findMaterial = async () => ({ price });
      globalThis.__checkoutTest.verifyDiscount = async () => ({
        valid: true,
        discountAmountPercent: percent,
      });

      const response = await initiateRoute.POST(
        makeRequest("/api/checkout/initiate", {
          body: { materialId: "m1", amount: price, asset: "USDC", discountCode: "CODE" },
        })
      );

      assert.equal(response.status, 201);
      const intent = globalThis.__checkoutTest.inserted[0].doc;
      assert.equal(intent.originalAmount, `${price}.0000000`);
      assert.equal(intent.discountAmount, discount);
      assert.equal(intent.finalBaseAmount, final);
      assert.equal(globalThis.__checkoutTest.taxCalls[0].amount, Number(final));
    });
  }

  it("stores tax and total as 7-decimal strings", async () => {
    globalThis.__checkoutTest.findMaterial = async () => ({ price: 9 });
    globalThis.__checkoutTest.verifyDiscount = async () => ({ valid: true, discountAmountPercent: 10 });
    globalThis.__checkoutTest.applyTax = async (input) => {
      globalThis.__checkoutTest.taxCalls.push(input);
      return { taxAmount: 0.6075, taxRateBps: 750, totalAmount: 8.7075, geolocation: { countryCode: "DE" } };
    };

    const response = await initiateRoute.POST(
      makeRequest("/api/checkout/initiate", {
        body: { materialId: "m1", amount: 9, asset: "USDC", discountCode: "CODE" },
      })
    );

    assert.equal(response.status, 201);
    const intent = globalThis.__checkoutTest.inserted[0].doc;
    assert.equal(intent.taxAmount, "0.6075000");
    assert.equal(intent.totalAmount, "8.7075000");
    assert.equal(intent.discountBps, 1000);
  });
});

describe("POST /api/checkout/initiate: material lookup", () => {
  it("returns 404 when the material is not in the database", async () => {
    globalThis.__checkoutTest.findMaterial = async () => null;

    const response = await initiateRoute.POST(
      makeRequest("/api/checkout/initiate", {
        body: { materialId: "unknown", amount: 0.01, asset: "USDC" },
      })
    );

    assert.equal(response.status, 404);
    assert.deepEqual(await jsonOf(response), { error: "Material not found" });
    assert.equal(globalThis.__checkoutTest.taxCalls.length, 0);
    assert.equal(globalThis.__checkoutTest.inserted.length, 0);
  });

  it("prices from the database material, not the client amount", async () => {
    globalThis.__checkoutTest.findMaterial = async () => ({ price: 12 });

    const response = await initiateRoute.POST(
      makeRequest("/api/checkout/initiate", {
        body: { materialId: "m1", amount: 0.01, asset: "USDC" },
      })
    );

    assert.equal(response.status, 201);
    assert.equal(globalThis.__checkoutTest.taxCalls[0].amount, 12);
    assert.equal(globalThis.__checkoutTest.inserted[0].doc.originalAmount, "12.0000000");
  });
});
