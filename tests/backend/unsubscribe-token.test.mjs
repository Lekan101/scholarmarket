/**
 * Unit tests for unsubscribe token signing and verification
 * (src/lib/email/templates/unsubscribe.js).
 */
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, it } from "node:test";

import {
  UNSUBSCRIBE_CATEGORIES,
  buildUnsubscribeUrl,
  createUnsubscribeToken,
  verifyUnsubscribeToken,
} from "../../src/lib/email/templates/unsubscribe.js";

const SECRET = "unit-test-unsubscribe-secret";
const savedEnv = {};

function encode(payload) {
  return Buffer.from(JSON.stringify(payload)).toString("base64url");
}

function signWith(secret, body) {
  return createHmac("sha256", secret).update(body).digest("base64url");
}

beforeEach(() => {
  for (const key of ["UNSUBSCRIBE_SECRET", "JWT_SECRET", "NEXT_PUBLIC_APP_URL"]) {
    savedEnv[key] = process.env[key];
    delete process.env[key];
  }
  process.env.UNSUBSCRIBE_SECRET = SECRET;
});

afterEach(() => {
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("createUnsubscribeToken / verifyUnsubscribeToken", () => {
  it("round-trips the email and category", () => {
    for (const category of Object.values(UNSUBSCRIBE_CATEGORIES)) {
      const token = createUnsubscribeToken({ email: "reader@example.com", category });
      assert.deepEqual(verifyUnsubscribeToken(token), { email: "reader@example.com", category });
    }
  });

  it("produces a body.signature token signed with HMAC-SHA256", () => {
    const token = createUnsubscribeToken({ email: "reader@example.com", category: "reminders" });
    const [body, signature] = token.split(".");
    assert.equal(signature, signWith(SECRET, body));
  });

  it("rejects a tampered payload", () => {
    const token = createUnsubscribeToken({ email: "reader@example.com", category: "reminders" });
    const [, signature] = token.split(".");
    const forgedBody = encode({ email: "victim@example.com", category: "reminders" });
    assert.equal(verifyUnsubscribeToken(`${forgedBody}.${signature}`), null);
  });

  it("rejects a tampered signature", () => {
    const token = createUnsubscribeToken({ email: "reader@example.com", category: "reminders" });
    const [body, signature] = token.split(".");
    const flipped = (signature[0] === "A" ? "B" : "A") + signature.slice(1);
    assert.equal(verifyUnsubscribeToken(`${body}.${flipped}`), null);
    assert.equal(verifyUnsubscribeToken(`${body}.${signature.slice(0, -2)}`), null);
  });

  it("rejects a token signed with a different secret", () => {
    const body = encode({ email: "reader@example.com", category: "reminders" });
    assert.equal(verifyUnsubscribeToken(`${body}.${signWith("other-secret", body)}`), null);
  });

  it("has no expiry: the payload carries only email and category", () => {
    // RFC 8058 links must keep working, so tokens deliberately never expire.
    const token = createUnsubscribeToken({ email: "reader@example.com", category: "productUpdates" });
    const payload = JSON.parse(Buffer.from(token.split(".")[0], "base64url").toString("utf8"));
    assert.deepEqual(Object.keys(payload).sort(), ["category", "email"]);
    assert.ok(verifyUnsubscribeToken(token));
  });

  it("refuses to create a token for an unknown category", () => {
    assert.throws(
      () => createUnsubscribeToken({ email: "reader@example.com", category: "marketing" }),
      /Unsupported unsubscribe category/
    );
  });

  it("rejects a correctly signed token with an unknown category", () => {
    const body = encode({ email: "reader@example.com", category: "marketing" });
    assert.equal(verifyUnsubscribeToken(`${body}.${signWith(SECRET, body)}`), null);
  });

  it("refuses to create a token without an email", () => {
    assert.throws(() => createUnsubscribeToken({ category: "reminders" }), /requires an email/);
  });

  it("rejects malformed tokens", () => {
    const notJson = Buffer.from("not json").toString("base64url");
    const noEmail = encode({ category: "reminders" });
    for (const token of [
      undefined,
      null,
      42,
      "",
      "no-dot",
      ".",
      "body.",
      ".signature",
      `${notJson}.${signWith(SECRET, notJson)}`,
      `${noEmail}.${signWith(SECRET, noEmail)}`,
    ]) {
      assert.equal(verifyUnsubscribeToken(token), null, String(token));
    }
  });

  it("falls back to JWT_SECRET when UNSUBSCRIBE_SECRET is unset", () => {
    delete process.env.UNSUBSCRIBE_SECRET;
    process.env.JWT_SECRET = "jwt-fallback-secret";
    const token = createUnsubscribeToken({ email: "reader@example.com", category: "reminders" });
    const [body, signature] = token.split(".");
    assert.equal(signature, signWith("jwt-fallback-secret", body));
    assert.ok(verifyUnsubscribeToken(token));
  });

  it("fails closed when no secret is configured", () => {
    const token = createUnsubscribeToken({ email: "reader@example.com", category: "reminders" });
    delete process.env.UNSUBSCRIBE_SECRET;

    assert.throws(
      () => createUnsubscribeToken({ email: "reader@example.com", category: "reminders" }),
      /not configured/
    );
    assert.equal(verifyUnsubscribeToken(token), null);
  });
});

describe("buildUnsubscribeUrl", () => {
  it("embeds a verifiable token in an absolute URL", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://scholarmarket.example";
    const url = new URL(buildUnsubscribeUrl({ email: "reader@example.com", category: "reminders" }));
    assert.equal(url.origin, "https://scholarmarket.example");
    assert.equal(url.pathname, "/api/email/unsubscribe");
    assert.deepEqual(verifyUnsubscribeToken(url.searchParams.get("token")), {
      email: "reader@example.com",
      category: "reminders",
    });
  });
});
