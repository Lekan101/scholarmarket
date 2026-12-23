import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import jwt from "jsonwebtoken";
import { processUpload } from "../uploadService";
import { createDirectUpload, verifyDirectUpload } from "../directUpload";

const mocks = vi.hoisted(() => ({ privateFile: vi.fn(), publicFile: vi.fn(), json: vi.fn(), privateSign: vi.fn(), publicSign: vi.fn(), access: vi.fn(), listed: [], updates: vi.fn() }));
vi.mock("@/lib/pinata", () => ({ pinata: {
  upload: { private: { file: mocks.privateFile, createSignedURL: mocks.privateSign }, public: { file: mocks.publicFile, json: mocks.json, createSignedURL: mocks.publicSign } },
  gateways: { public: { convert: async (cid) => `https://gateway.example.com/ipfs/${cid}` }, private: { createAccessLink: mocks.access } },
  files: { private: { list: () => ({ cid: () => ({ limit: async () => ({ files: mocks.listed }) }) }) } },
} }));
vi.mock("@/lib/ipfs/uploadValidator", () => ({
  ALLOWED_FILE_TYPES: ["application/pdf"], ALLOWED_IMAGE_TYPES: ["image/png"], MAX_FILE_SIZE_BYTES: 1000000, MAX_THUMBNAIL_SIZE_BYTES: 100000,
  validateUploadedFile: async () => ({ valid: true }), validateUploadRequest: async () => ({ valid: true }),
}));
vi.mock("@/lib/mongodb", () => ({ getDb: async () => ({ collection: () => ({ updateOne: mocks.updates }) }) }));
vi.mock("@/lib/publishing/quarantine", () => ({ createQuarantineRecord: async () => ({ contentHash: "privatecid", state: "pending" }) }));
vi.mock("@/lib/backend/outbox", () => ({ enqueueSideEffect: async () => ({}) }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn() } }));
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("JWT_SECRET", "test-upload-signing-key-with-at-least-32-characters");
  mocks.privateFile.mockResolvedValue({ cid: "bafyprivate12345678901234567890" });
  mocks.json.mockResolvedValue({ cid: "bafymetadata" });
  mocks.privateSign.mockResolvedValue("https://uploads.example.com/private-signed");
  mocks.publicSign.mockResolvedValue("https://uploads.example.com/public-signed");
  mocks.access.mockResolvedValue("https://gateway.example.com/private-inspection");
  vi.stubGlobal("fetch", vi.fn(async () => new Response("%PDF-1.7")));
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
describe("private material uploads", () => {
  it("stores documents privately and leaves file references out of public metadata", async () => {
    const file = new File(["%PDF-1.7"], "notes.pdf", { type: "application/pdf" });
    const form = new FormData();
    form.set("title", "Calculus");
    form.set("storageKey", "user-supplied-cid");
    form.set("fileUrl", "https://public.example.com/file");
    const result = await processUpload({ file, form, uploaderAddress: "GCREATOR" });
    expect(result.ok).toBe(true);
    expect(mocks.privateFile).toHaveBeenCalledWith(file);
    expect(mocks.publicFile).not.toHaveBeenCalled();
    const metadata = mocks.json.mock.calls[0][0];
    expect(metadata.storageKey).toBeUndefined();
    expect(metadata.properties.fileUrl).toBeUndefined();
    expect(JSON.stringify(metadata)).not.toContain("bafyprivate");
    expect(mocks.updates).toHaveBeenCalledWith({ _id: "bafyprivate12345678901234567890:gcreator" }, expect.objectContaining({ $setOnInsert: expect.objectContaining({ storageNetwork: "private", uploaderAddress: "gcreator" }) }), { upsert: true });
  });
  it("signs private document uploads and public thumbnail uploads", async () => {
    await createDirectUpload({ name: "notes.pdf", mimeType: "application/pdf", size: 8, kind: "material" }, "GCREATOR");
    await createDirectUpload({ name: "cover.png", mimeType: "image/png", size: 8, kind: "thumbnail" }, "GCREATOR");
    expect(mocks.privateSign).toHaveBeenCalledOnce();
    expect(mocks.publicSign).toHaveBeenCalledOnce();
  });
  it("rejects a pinned file from a different upload even when its size and MIME match", async () => {
    const { token } = await createDirectUpload({ name: "notes.pdf", mimeType: "application/pdf", size: 8, kind: "material" }, "GCREATOR");
    mocks.listed = [{ cid: "bafyprivate12345678901234567890", size: 8, mime_type: "application/pdf", keyvalues: { scholarmarketUploadId: "different-upload" } }];
    await expect(verifyDirectUpload({ cid: mocks.listed[0].cid, token, uploader: "GCREATOR" })).rejects.toThrow("Pinned file not found");
    expect(fetch).not.toHaveBeenCalled();
  });
  it("verifies the matching private upload without persisting its provider access link", async () => {
    const { token } = await createDirectUpload({ name: "notes.pdf", mimeType: "application/pdf", size: 8, kind: "material" }, "GCREATOR");
    mocks.listed = [{ cid: "bafyprivate12345678901234567890", size: 8, mime_type: "application/pdf", keyvalues: { scholarmarketUploadId: jwt.decode(token).uploadId } }];
    const file = await verifyDirectUpload({ cid: mocks.listed[0].cid, token, uploader: "GCREATOR" });
    expect(file.url).toBeNull();
    expect(file.cid).toBe(mocks.listed[0].cid);
  });
});
