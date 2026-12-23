import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  getTrustedClientIp,
  getTrustedProxyHops,
  normalizeClaimedCountry,
} from "../../src/lib/checkout/buyerLocation.js";

const headersOf = (values) => new Headers(values);

describe("getTrustedProxyHops", () => {
  it("defaults to one hop", () => {
    assert.equal(getTrustedProxyHops({}), 1);
    assert.equal(getTrustedProxyHops({ TRUSTED_PROXY_HOPS: "" }), 1);
  });

  it("reads a configured hop count", () => {
    assert.equal(getTrustedProxyHops({ TRUSTED_PROXY_HOPS: "0" }), 0);
    assert.equal(getTrustedProxyHops({ TRUSTED_PROXY_HOPS: "2" }), 2);
  });

  it("falls back to the default for invalid values", () => {
    for (const value of ["-1", "1.5", "abc", "99"]) {
      assert.equal(getTrustedProxyHops({ TRUSTED_PROXY_HOPS: value }), 1, value);
    }
  });
});

describe("getTrustedClientIp", () => {
  it("takes the address appended by the single trusted proxy", () => {
    const headers = headersOf({ "x-forwarded-for": "203.0.113.7" });
    assert.equal(getTrustedClientIp(headers, { trustedProxyHops: 1 }), "203.0.113.7");
  });

  it("ignores entries the client prepended to X-Forwarded-For", () => {
    const headers = headersOf({ "x-forwarded-for": "1.1.1.1, 9.9.9.9, 203.0.113.7" });
    assert.equal(getTrustedClientIp(headers, { trustedProxyHops: 1 }), "203.0.113.7");
  });

  it("walks back one entry per additional trusted proxy", () => {
    const headers = headersOf({ "x-forwarded-for": "1.1.1.1, 203.0.113.7, 10.0.0.2" });
    assert.equal(getTrustedClientIp(headers, { trustedProxyHops: 2 }), "203.0.113.7");
  });

  it("returns null when the chain is shorter than the trusted hop count", () => {
    const headers = headersOf({ "x-forwarded-for": "203.0.113.7" });
    assert.equal(getTrustedClientIp(headers, { trustedProxyHops: 2 }), null);
  });

  it("trusts no forwarding header when no proxy is configured", () => {
    const headers = headersOf({ "x-forwarded-for": "203.0.113.7", "x-real-ip": "203.0.113.7" });
    assert.equal(getTrustedClientIp(headers, { trustedProxyHops: 0 }), null);
  });

  it("never falls back to the client-settable X-Real-IP header", () => {
    const headers = headersOf({ "x-real-ip": "1.1.1.1" });
    assert.equal(getTrustedClientIp(headers, { trustedProxyHops: 1 }), null);
  });

  it("skips empty entries", () => {
    const headers = headersOf({ "x-forwarded-for": "1.1.1.1, , 203.0.113.7 ," });
    assert.equal(getTrustedClientIp(headers, { trustedProxyHops: 1 }), "203.0.113.7");
  });
});

describe("normalizeClaimedCountry", () => {
  it("upper-cases a two-letter code", () => {
    assert.equal(normalizeClaimedCountry(" ng "), "NG");
  });

  it("rejects missing or malformed values", () => {
    for (const value of [undefined, null, "", "NGA", "N1", 42, {}]) {
      assert.equal(normalizeClaimedCountry(value), null, String(value));
    }
  });
});
