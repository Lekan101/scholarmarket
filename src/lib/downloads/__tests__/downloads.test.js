import { createHash } from "node:crypto";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { ObjectId } from "mongodb";
import { handleDownload } from "../handler";
import { issueDownloadToken, readDownloadToken } from "../tokens";
import { publicMaterial } from "@/lib/materials/publicMaterial";

const mocks = vi.hoisted(() => ({ user: null, db: null, verify: vi.fn(), audit: vi.fn(), privateUrl: vi.fn() }));
vi.mock("@/lib/api/auth", () => ({ getUserFromCookie: async () => mocks.user }));
vi.mock("@/lib/mongodb", () => ({ getDb: async () => mocks.db }));
vi.mock("@/lib/entitlement", () => ({ verifyEntitlement: mocks.verify }));
vi.mock("@/lib/api/audit", () => ({ auditLog: mocks.audit }));
vi.mock("@/lib/api/hardening", () => ({ withApiHardening: (_req, _options, handler) => handler() }));
vi.mock("../privateStorage", () => ({ privateFileUrl: mocks.privateUrl }));
const id = "507f1f77bcf86cd799439011";
const cid = "bafyprivatefile12345678901234567890";
let material, quarantine, storedFile;
const request = (query = "") => new Request(`https://example.com/api/download/${id}${query}`, { headers: { "x-forwarded-for": "192.0.2.1" } });
async function link() { return (await (await handleDownload(request(), id)).json()).downloadUrl; }
beforeEach(() => {
  vi.stubEnv("DOWNLOAD_SIGNING_SECRET", "a-test-key-for-downloads-with-at-least-32-characters");
  vi.clearAllMocks();
  mocks.user = { sub: "learner", walletAddress: "GBUYER" };
  material = { _id: new ObjectId(id), title: "Calculus", price: 2, visibility: "public", userAddress: "GCREATOR", cid, revisions: [{ id: "rev-1", cid, fileName: "notes.pdf" }] };
  quarantine = null;
  storedFile = { storageNetwork: "private", uploaderAddress: "gcreator" };
  mocks.db = { collection: (name) => ({ findOne: async () => name === "materials" ? material : name === "private_files" ? storedFile : quarantine }) };
  mocks.verify.mockResolvedValue({ hasAccess: true, source: "cache" });
  mocks.privateUrl.mockResolvedValue("https://private.example.com/signed-provider-link");
  vi.stubGlobal("fetch", vi.fn(async () => new Response("private file bytes")));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
describe("protected downloads", () => {
  it("requires a session and rejects another buyer's wallet", async () => {
    mocks.user = null;
    expect((await handleDownload(request(), id)).status).toBe(401);
    mocks.user = { sub: "learner", walletAddress: "GBUYER" };
    expect((await handleDownload(request("?buyerAddress=GOTHER"), id)).status).toBe(403);
  });
  it("denies non-purchasers before accessing private storage", async () => {
    mocks.verify.mockResolvedValue({ hasAccess: false });
    const response = await handleDownload(request(), id);
    expect(response.status).toBe(403);
    expect(mocks.privateUrl).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });
  it("issues a five-minute URL with no storage references, including in revisions", async () => {
    const response = await handleDownload(request(), id);
    const body = await response.json();
    expect(body.expiresIn).toBe(300);
    expect(body.downloadUrl).toMatch(`/api/download/${id}?token=`);
    expect(JSON.stringify(body)).not.toContain(cid);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ actor: "learner", ipHash: expect.stringMatching(/^[a-f0-9]{64}$/), status: 200 }));
  });
  it("streams private content behind the same session without exposing the provider URL", async () => {
    const url = await link();
    const response = await handleDownload(new Request(`https://example.com${url}`), id);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("private file bytes");
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("content-disposition")).toContain("attachment");
    expect(mocks.privateUrl).toHaveBeenCalledWith(cid);
    expect(mocks.verify).toHaveBeenCalledTimes(2);
  });
  it("rejects a copied link in a different user's session", async () => {
    const url = await link();
    mocks.user = { sub: "another-learner", walletAddress: "GOTHER" };
    expect((await handleDownload(new Request(`https://example.com${url}`), id)).status).toBe(403);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("expires at exactly 300 seconds", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-23T10:00:00Z"));
    const url = await link();
    vi.setSystemTime(new Date("2026-12-23T10:05:00Z"));
    expect((await handleDownload(new Request(`https://example.com${url}`), id)).status).toBe(403);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("honors entitlement revocation after a link was issued", async () => {
    const url = await link();
    mocks.verify.mockResolvedValue({ hasAccess: false });
    expect((await handleDownload(new Request(`https://example.com${url}`), id)).status).toBe(403);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("pins a token to the selected revision", async () => {
    const response = await handleDownload(request("?revision=rev-1"), id);
    const url = (await response.json()).downloadUrl;
    const token = new URL(`https://example.com${url}`).searchParams.get("token");
    expect(readDownloadToken(token, { materialId: id, userId: "learner", walletAddress: "gbuyer" }).revision).toBe("rev-1");
  });
  it("does not accept a token for a different material", () => {
    const token = issueDownloadToken({ materialId: id, userId: "learner", walletAddress: "gbuyer" });
    expect(() => readDownloadToken(token, { materialId: "different", userId: "learner", walletAddress: "gbuyer" })).toThrow();
  });
  it("blocks deleted and quarantined files even for purchasers", async () => {
    quarantine = { state: "pending" };
    expect((await handleDownload(request(), id)).status).toBe(403);
    material.deletedAt = new Date();
    expect((await handleDownload(request(), id)).status).toBe(404);
  });
  it("verifies a stored SHA-256 checksum before releasing file content", async () => {
    material.sha256Hash = createHash("sha256").update("private file bytes").digest("hex");
    const url = await link();
    expect((await handleDownload(new Request(`https://example.com${url}`), id)).status).toBe(200);
    fetch.mockResolvedValueOnce(new Response("corrupted content"));
    expect((await handleDownload(new Request(`https://example.com${url}`), id)).status).toBe(422);
  });
  it("requires a private file record belonging to the material creator", async () => {
    storedFile = null;
    expect((await handleDownload(request(), id)).status).toBe(503);
    storedFile = { storageNetwork: "private", uploaderAddress: "someone-else" };
    expect((await handleDownload(request(), id)).status).toBe(403);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("fails closed on storage or entitlement service errors", async () => {
    mocks.verify.mockRejectedValue(new Error("RPC unavailable"));
    expect((await handleDownload(request(), id)).status).toBe(503);
  });
  it("redacts nested catalog and revision file references", () => {
    expect(publicMaterial({ title: "Math", cid, fileUrl: "https://public/file", revisions: [{ cid, storageKey: cid, changelog: "Updated" }] })).toEqual({ title: "Math", revisions: [{ changelog: "Updated" }] });
  });
});
