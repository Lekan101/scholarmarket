import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { Keypair, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { verifyEntitlement, decodeBoolean, decodeSettlementState } from "../entitlement";
const mocks = vi.hoisted(() => ({ db: null }));
vi.mock("@/lib/mongodb.js", () => ({ getDb: async () => mocks.db }));
vi.mock("@/lib/config/chain.js", async () => {
  const { StrKey, Networks } = await import("@stellar/stellar-sdk");
  return { PURCHASE_MANAGER_CONTRACT_ID: StrKey.encodeContract(Buffer.alloc(32, 1)), STELLAR_RPC_URL: "https://rpc.example.com", NETWORK_PASSPHRASE: Networks.TESTNET };
});
beforeEach(() => { mocks.db = { collection: () => ({ findOne: async () => null, updateOne: async () => ({}) }) }; });
afterEach(() => vi.unstubAllGlobals());
describe("entitlement RPC correctness", () => {
  it("decodes ScVal booleans exactly", () => {
    expect(decodeBoolean(xdr.ScVal.scvBool(true).toXDR("base64"))).toBe(true);
    expect(decodeBoolean(xdr.ScVal.scvBool(false).toXDR("base64"))).toBe(false);
    expect(decodeBoolean(nativeToScVal("true").toXDR("base64"))).toBe(false);
  });
  it("decodes the settlement enum as a typed value", () => {
    expect(decodeSettlementState(xdr.ScVal.scvVec([nativeToScVal("Refunded", { type: "symbol" })]).toXDR("base64"))).toBe("Refunded");
    expect(decodeSettlementState(xdr.ScVal.scvVoid().toXDR("base64"))).toBeNull();
  });
  it("builds a real read-only contract call and honors a positive chain result", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ json: async () => ({ result: { results: [{ xdr: xdr.ScVal.scvBool(true).toXDR("base64") }] } }) })));
    const result = await verifyEntitlement("ab".repeat(32), Keypair.random().publicKey());
    expect(result).toEqual({ hasAccess: true, source: "chain" });
    const body = JSON.parse(fetch.mock.calls[0][1].body);
    expect(body.method).toBe("simulateTransaction");
    expect(body.params.transaction.length).toBeGreaterThan(100);
  });
  it("fails closed on RPC errors", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("RPC offline"); }));
    expect((await verifyEntitlement("ab".repeat(32), Keypair.random().publicKey())).hasAccess).toBe(false);
  });
});
