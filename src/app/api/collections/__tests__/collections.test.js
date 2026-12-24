import { beforeEach, describe, expect, it, vi } from "vitest";
import { ObjectId } from "mongodb";

const mocks = vi.hoisted(() => ({ user: { sub: "owner" }, db: null }));
vi.mock("@/lib/api/auth", () => ({ getUserFromCookie: async () => mocks.user }));
vi.mock("@/lib/api/hardening", () => ({ withApiHardening: (_request, _options, handler) => handler() }));
vi.mock("@/lib/mongodb", () => ({ getDb: async () => mocks.db }));
import { GET, POST } from "../route";
import { GET as detail, PATCH } from "../[id]/route";

const id = "507f1f77bcf86cd799439011";
const materialId = "507f1f77bcf86cd799439012";
const context = { params: Promise.resolve({ id }) };
let collections, materials, collection;
const request = (body) => new Request("https://example.com/api/collections", { method: "POST", body: JSON.stringify(body) });

beforeEach(() => {
  mocks.user = { sub: "owner" };
  collection = { _id: new ObjectId(id), creatorId: "owner", title: "Finals", visibility: "private", materialIds: [materialId] };
  collections = {
    findOne: vi.fn(async () => collection),
    find: vi.fn(() => ({ sort: () => ({ toArray: async () => [collection] }) })),
    insertOne: vi.fn(async () => ({ insertedId: new ObjectId(id) })),
    findOneAndUpdate: vi.fn(async () => collection),
  };
  materials = { find: vi.fn(() => ({ toArray: async () => [{ _id: new ObjectId(materialId), title: "Calculus", price: 2 }] })) };
  mocks.db = { collection: (name) => name === "collections" ? collections : materials };
});

describe("collection API", () => {
  it("requires authentication for the user's list", async () => {
    mocks.user = null;
    expect((await GET(request())).status).toBe(401);
  });
  it("creates a private collection by default and returns its canonical ID", async () => {
    const response = await POST(request({ title: " Finals ", materialIds: [materialId, materialId] }));
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ _id: id, title: "Finals", visibility: "private", materialIds: [materialId] });
  });
  it("rejects missing names and invalid visibility", async () => {
    expect((await POST(request({ title: " ", materialIds: [] }))).status).toBe(400);
    expect((await POST(request({ title: "Finals", materialIds: [], visibility: "secret" }))).status).toBe(400);
  });
  it("includes catalog prices in the overview", async () => {
    expect((await (await GET(request())).json())[0].materials[0].price).toBe(2);
  });
  it("hides private and legacy collections from anonymous viewers", async () => {
    mocks.user = null;
    expect((await detail(request(), context)).status).toBe(404);
    delete collection.visibility;
    expect((await detail(request(), context)).status).toBe(404);
  });
  it("hides private collections from other users", async () => {
    mocks.user = { sub: "other" };
    expect((await detail(request(), context)).status).toBe(404);
  });
  it("allows owners to read private collections", async () => {
    expect(await (await detail(request(), context)).json()).toMatchObject({ isOwner: true, title: "Finals" });
  });
  it("allows anonymous public reads without exposing creator IDs or file locations", async () => {
    mocks.user = null;
    collection.visibility = "public";
    const body = await (await detail(request(), context)).json();
    expect(body.isOwner).toBe(false);
    expect(body.creatorId).toBeUndefined();
    expect(materials.find).toHaveBeenCalledWith(expect.objectContaining({ visibility: "public", deletedAt: null }), { projection: { title: 1, description: 1, price: 1, assetCode: 1, currency: 1 } });
  });
  it("requires authentication for membership changes", async () => {
    mocks.user = null;
    expect((await PATCH(request({ action: "add", materialId }), context)).status).toBe(401);
    expect(collections.findOneAndUpdate).not.toHaveBeenCalled();
  });
  it.each([["add", "$addToSet"], ["remove", "$pull"]])("uses an owner-scoped atomic %s", async (action, operator) => {
    expect((await PATCH(request({ action, materialId }), context)).status).toBe(200);
    expect(collections.findOneAndUpdate).toHaveBeenCalledWith({ _id: new ObjectId(id), creatorId: "owner" }, expect.objectContaining({ [operator]: { materialIds: materialId } }), { returnDocument: "after" });
  });
  it("does not update collections belonging to other users", async () => {
    collections.findOneAndUpdate.mockResolvedValue(null);
    expect((await PATCH(request({ visibility: "public" }), context)).status).toBe(404);
  });
  it("supports publishing and revoking public access", async () => {
    for (const visibility of ["public", "private"]) {
      expect((await PATCH(request({ visibility }), context)).status).toBe(200);
      expect(collections.findOneAndUpdate).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ $set: expect.objectContaining({ visibility }) }), expect.anything());
    }
  });
  it("rejects malformed membership and unknown updates", async () => {
    for (const body of [null, {}, { action: "replace", materialId }, { materialId: {} }, { visibility: "secret" }]) {
      expect((await PATCH(request(body), context)).status).toBe(400);
    }
    expect(collections.findOneAndUpdate).not.toHaveBeenCalled();
  });
  it("resolves custom public URLs", async () => {
    mocks.user = null;
    collection.visibility = "public";
    collection.shareSlug = "calculus-finals";
    expect((await detail(request(), { params: Promise.resolve({ id: "calculus-finals" }) })).status).toBe(200);
    expect(collections.findOne).toHaveBeenCalledWith({ shareSlug: "calculus-finals" });
  });
  it("rejects a custom URL that is already taken", async () => {
    collections.insertOne.mockRejectedValue({ code: 11000 });
    expect((await POST(request({ title: "Finals", materialIds: [], shareSlug: "calculus-finals" }))).status).toBe(409);
  });
  it("rejects invalid detail IDs", async () => {
    expect((await detail(request(), { params: Promise.resolve({ id: "!invalid" }) })).status).toBe(400);
  });
});
