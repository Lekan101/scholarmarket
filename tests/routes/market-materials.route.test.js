import { beforeEach, describe, expect, it, vi } from "vitest";
import { ObjectId } from "mongodb";

const mocks = vi.hoisted(() => ({
  findOne: vi.fn(),
  audit: vi.fn(),
  search: vi.fn(),
  cacheGet: vi.fn(),
  cacheSet: vi.fn(),
}));
vi.mock("@/lib/mongodb", () => ({ getDb: async () => ({ collection: () => ({ findOne: mocks.findOne }) }) }));
vi.mock("@/lib/api/hardening", () => ({ withApiHardening: (_r, _o, handler) => handler(undefined) }));
vi.mock("@/lib/api/audit", () => ({ auditLog: mocks.audit }));
vi.mock("@/lib/cache/redis", () => ({ cacheGet: mocks.cacheGet, cacheSet: mocks.cacheSet }));
vi.mock("@/lib/backend/materialSearch", () => ({ searchMaterials: mocks.search }));
vi.mock("@/lib/api/readCache", () => ({ withReadCache: (_req, body) => Response.json(body) }));

import { GET } from "@/app/api/market-materials/route";

const id = "507f1f77bcf86cd799439011";
const get = (query) => GET(new Request(`https://example.com/api/market-materials?${query}`));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.cacheGet.mockResolvedValue(null);
});

describe("GET /api/market-materials single item", () => {
  it("requires a published, public, non-deleted material", async () => {
    mocks.findOne.mockResolvedValue({ _id: id, title: "Calc", storageKey: "secret", status: "published" });
    const response = await get(`id=${id}`);
    expect(response.status).toBe(200);
    expect(mocks.findOne).toHaveBeenCalledWith({
      _id: new ObjectId(id),
      status: "published",
      deletedAt: null,
      visibility: "public",
    });
    const body = await response.json();
    expect(body.title).toBe("Calc");
    expect(body.storageKey).toBeUndefined();
  });

  it("returns 404 when no published material matches", async () => {
    mocks.findOne.mockResolvedValue(null);
    expect((await get(`id=${id}`)).status).toBe(404);
  });

  it("returns 400 for an invalid id", async () => {
    expect((await get("id=nope")).status).toBe(400);
    expect(mocks.findOne).not.toHaveBeenCalled();
  });

  it("returns 500 and audits database errors", async () => {
    mocks.findOne.mockRejectedValue(new Error("db down"));
    expect((await get(`id=${id}`)).status).toBe(500);
    expect(mocks.audit).toHaveBeenCalledWith(
      expect.objectContaining({ event: "market_materials_failed", status: 500, reason: "db down" })
    );
  });
});

describe("GET /api/market-materials list", () => {
  it("serves cached pages without searching", async () => {
    mocks.cacheGet.mockResolvedValue({ items: [], total: 0 });
    expect((await get("page=1")).status).toBe(200);
    expect(mocks.search).not.toHaveBeenCalled();
  });

  it("searches and caches the page", async () => {
    mocks.search.mockResolvedValue({ items: [{ _id: "a", fileUrl: "x" }], total: 1, facets: {} });
    const body = await (await get("page=1&pageSize=10")).json();
    expect(body).toMatchObject({ page: 1, pageSize: 10, total: 1, totalPages: 1 });
    expect(body.items[0].fileUrl).toBeUndefined();
    expect(mocks.cacheSet).toHaveBeenCalledWith("market-materials:private-v1:page=1&pageSize=10", expect.any(Object), 600);
  });
});
