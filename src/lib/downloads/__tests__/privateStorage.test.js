import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { privateFileUrl } from "../privateStorage";
const mocks = vi.hoisted(() => ({ access: vi.fn() }));
vi.mock("@/lib/pinata", () => ({ pinata: { gateways: { private: { createAccessLink: mocks.access } } } }));
const cid = "bafyprivate12345678901234567890";
beforeEach(() => { vi.clearAllMocks(); vi.stubEnv("PINATA_GATEWAY", "private.example.com"); });
afterEach(() => vi.unstubAllEnvs());
describe("private storage proxy", () => {
  it("requests only a short provider link on the configured gateway", async () => {
    mocks.access.mockResolvedValue(`https://private.example.com/files/${cid}?signature=example`);
    expect(await privateFileUrl(cid)).toContain("https://private.example.com/");
    expect(mocks.access).toHaveBeenCalledWith({ cid, expires: 30 });
  });
  it("rejects arbitrary file URLs and unexpected upstream hosts", async () => {
    await expect(privateFileUrl("https://other.example.com/file")).rejects.toThrow("Invalid private file reference");
    expect(mocks.access).not.toHaveBeenCalled();
    mocks.access.mockResolvedValue("https://other.example.com/file");
    await expect(privateFileUrl(cid)).rejects.toThrow("Unexpected private gateway URL");
  });
});
