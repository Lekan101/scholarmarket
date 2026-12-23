/**
 * Route tests for GET and the RFC 8058 one-click POST of
 * /api/email/unsubscribe (src/app/api/email/unsubscribe/route.js).
 *
 * next/server, MongoDB and the API hardening wrapper are replaced through
 * node:module registerHooks; the real token signing code is used.
 */
import assert from "node:assert/strict";
import { existsSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { beforeEach, describe, it } from "node:test";
import { pathToFileURL } from "node:url";

process.env.UNSUBSCRIBE_SECRET = "route-test-unsubscribe-secret";

const stub = (code) => `data:text/javascript,${encodeURIComponent(code.trim())}`;

const modules = {
  "next/server": stub(`
    export class NextResponse extends Response {
      static json(body, init = {}) {
        return new Response(JSON.stringify(body), {
          status: init.status ?? 200,
          headers: { "content-type": "application/json" },
        });
      }
    }
  `),
  "@/lib/mongodb": stub(`
    export async function getDb() {
      return globalThis.__unsubscribeTest.db;
    }
  `),
  "@/lib/api/hardening": stub(`
    const logger = { info() {}, warn() {}, error() {} };
    export async function withApiHardening(request, options, handler) {
      return handler(logger);
    }
  `),
};

const srcRoot = path.resolve("src");

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.prototype.hasOwnProperty.call(modules, specifier)) {
      return { url: modules[specifier], shortCircuit: true };
    }
    if (specifier.startsWith("@/")) {
      const relative = specifier.slice(2);
      for (const candidate of [relative, `${relative}.js`, path.join(relative, "index.js")]) {
        const absolute = path.join(srcRoot, candidate);
        if (existsSync(absolute) && statSync(absolute).isFile()) {
          return { url: pathToFileURL(absolute).href, shortCircuit: true };
        }
      }
    }
    return nextResolve(specifier, context);
  },
});

const route = await import("../../src/app/api/email/unsubscribe/route.js");
const { createUnsubscribeToken } = await import("../../src/lib/email/templates/unsubscribe.js");
const { UNSUBSCRIBE_CATEGORIES } = await import("../../src/lib/email/templates/unsubscribe.js");

function createDb(state) {
  return {
    collection(name) {
      assert.equal(name, "users");
      return {
        async findOne(query) {
          state.findQueries.push(query);
          if (state.dbError) throw state.dbError;
          return state.user;
        },
        async updateOne(filter, update) {
          state.updates.push({ filter, update });
          return { modifiedCount: 1 };
        },
      };
    },
  };
}

function makeRequest(token, { method = "GET", body } = {}) {
  const url = new URL("http://localhost/api/email/unsubscribe");
  if (token !== undefined) url.searchParams.set("token", token);
  const request = new Request(url, {
    method,
    ...(body !== undefined ? { body, headers: { "content-type": "application/x-www-form-urlencoded" } } : {}),
  });
  request.nextUrl = url;
  return request;
}

const validToken = () =>
  createUnsubscribeToken({ email: "reader@example.com", category: "reminders" });

beforeEach(() => {
  const state = {
    user: { _id: "user-1", email: "reader@example.com", notificationPreferences: { productUpdates: true } },
    dbError: null,
    findQueries: [],
    updates: [],
  };
  state.db = createDb(state);
  globalThis.__unsubscribeTest = state;
});

describe("GET /api/email/unsubscribe", () => {
  it("has a label for every unsubscribe category", () => {
    for (const category of Object.values(UNSUBSCRIBE_CATEGORIES)) {
      assert.equal(typeof route.UNSUBSCRIBE_CATEGORY_LABELS[category], "string");
      assert.ok(route.UNSUBSCRIBE_CATEGORY_LABELS[category].length > 0);
    }
  });

  it("opts the recipient out of the token's category only", async () => {
    const response = await route.GET(makeRequest(validToken()));

    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /text\/html/);
    assert.match(await response.text(), /inactivity reminder/);

    const { updates } = globalThis.__unsubscribeTest;
    assert.equal(updates.length, 1);
    assert.deepEqual(updates[0].filter, { _id: "user-1" });
    assert.deepEqual(updates[0].update.$set.notificationPreferences, {
      productUpdates: true,
      reminders: false,
    });
    assert.ok(updates[0].update.$set.notificationPreferencesUpdatedAt instanceof Date);
  });

  it("rejects a tampered token without touching the database", async () => {
    const [body, signature] = validToken().split(".");
    const forged = Buffer.from(
      JSON.stringify({ email: "victim@example.com", category: "reminders" })
    ).toString("base64url");

    for (const token of [`${forged}.${signature}`, `${body}.x${signature.slice(1)}`, "garbage", undefined]) {
      const response = await route.GET(makeRequest(token));
      assert.equal(response.status, 400, String(token));
      assert.deepEqual(await response.json(), { error: "Invalid or expired unsubscribe link" });
    }
    assert.equal(globalThis.__unsubscribeTest.findQueries.length, 0);
    assert.equal(globalThis.__unsubscribeTest.updates.length, 0);
  });

  it("confirms without an update when no user has the email", async () => {
    globalThis.__unsubscribeTest.user = null;
    const response = await route.GET(makeRequest(validToken()));

    assert.equal(response.status, 200);
    assert.equal(globalThis.__unsubscribeTest.updates.length, 0);
  });

  it("returns 500 when the database fails", async () => {
    globalThis.__unsubscribeTest.dbError = new Error("connection refused");
    const response = await route.GET(makeRequest(validToken()));

    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), { error: "Server error" });
  });
});

describe("POST /api/email/unsubscribe (RFC 8058 one-click)", () => {
  it("unsubscribes with List-Unsubscribe=One-Click", async () => {
    const response = await route.POST(
      makeRequest(validToken(), { method: "POST", body: "List-Unsubscribe=One-Click" })
    );

    assert.equal(response.status, 200);
    assert.equal(globalThis.__unsubscribeTest.updates.length, 1);
  });

  it("returns 400 without List-Unsubscribe=One-Click", async () => {
    for (const body of ["", "List-Unsubscribe=Other", "unsubscribe=yes"]) {
      const response = await route.POST(makeRequest(validToken(), { method: "POST", body }));
      assert.equal(response.status, 400, JSON.stringify(body));
      assert.deepEqual(await response.json(), { error: "Invalid one-click request" });
    }
    assert.equal(globalThis.__unsubscribeTest.updates.length, 0);
  });

  it("rejects an invalid token even with the one-click body", async () => {
    const response = await route.POST(
      makeRequest("not.a-valid-token", { method: "POST", body: "List-Unsubscribe=One-Click" })
    );

    assert.equal(response.status, 400);
    assert.equal(globalThis.__unsubscribeTest.updates.length, 0);
  });
});
