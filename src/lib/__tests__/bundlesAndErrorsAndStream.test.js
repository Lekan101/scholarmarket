import { describe, expect, it, vi, beforeEach } from "vitest";
import { getSafeClientErrorMessage, HttpError, ValidationError } from "@/lib/api/validation";
import {
  __resetStreamBusForTests,
  getActiveSubscriberCount,
  getReplayEventsAfter,
  publishUserStreamEvent,
  subscribeUserStream,
} from "@/lib/stream/eventBus";
import { createBundle, purchaseBundle } from "@/lib/bundles/bundleService";

describe("Safe client error helper (#291)", () => {
  it("exposes ValidationError and HttpError messages but hides unexpected errors", () => {
    expect(getSafeClientErrorMessage(new ValidationError("Invalid price"), "Server error")).toBe("Invalid price");
    expect(getSafeClientErrorMessage(new HttpError("Not found", 404), "Server error")).toBe("Not found");
    expect(getSafeClientErrorMessage(new Error("ECONNREFUSED 10.0.0.5:27017"), "Server error")).toBe("Server error");
  });
});

describe("User SSE event bus (#258)", () => {
  beforeEach(() => {
    __resetStreamBusForTests();
  });

  it("delivers events only to matching user and supports Last-Event-ID replay + cleanup", async () => {
    const aliceEvents = [];
    const bobEvents = [];
    const unsubAlice = subscribeUserStream("GALICE", (evt) => aliceEvents.push(evt));
    const unsubBob = subscribeUserStream("GBOB", (evt) => bobEvents.push(evt));

    const evt1 = await publishUserStreamEvent({
      userAddress: "GALICE",
      type: "purchase_confirmed",
      payload: { orderId: "o1" },
    });
    const evt2 = await publishUserStreamEvent({
      userAddress: "GALICE",
      type: "review_received",
      payload: { reviewId: "r1" },
    });

    expect(aliceEvents).toHaveLength(2);
    expect(bobEvents).toHaveLength(0);
    expect(getReplayEventsAfter("GALICE", evt1.id).map((e) => e.id)).toEqual([evt2.id]);

    unsubAlice();
    unsubBob();
    expect(getActiveSubscriberCount("GALICE")).toBe(0);
  });
});

describe("Material Bundles service (#251)", () => {
  it("rejects archived materials, non-discounted prices, and grants atomic entitlements on purchase", async () => {
    const insertedBundles = [];
    const insertedPurchases = [];
    const materials = [
      { _id: "mat-1", userAddress: "GCREATOR", price: 20, status: "active" },
      { _id: "mat-2", userAddress: "GCREATOR", price: 30, status: "active" },
      { _id: "mat-arch", userAddress: "GCREATOR", price: 15, status: "archived" },
    ];

    const db = {
      collection: (name) => {
        if (name === "materials") {
          return {
            find: ({ _id }) => ({
              toArray: async () =>
                materials.filter((m) => (_id?.$in || []).map(String).includes(String(m._id))),
            }),
          };
        }
        if (name === "bundles") {
          return {
            insertOne: async (doc) => {
              const saved = { ...doc, _id: "bundle-1" };
              insertedBundles.push(saved);
              return { insertedId: "bundle-1" };
            },
            findOne: async () => insertedBundles[0] || null,
          };
        }
        if (name === "purchases") {
          return {
            findOne: vi.fn().mockResolvedValue(null),
            insertMany: async (docs) => {
              insertedPurchases.push(...docs);
              return { insertedCount: docs.length };
            },
          };
        }
        throw new Error(`Unexpected collection ${name}`);
      },
    };

    await expect(
      createBundle(db, {
        creatorAddress: "GCREATOR",
        title: "Archived Pack",
        materialIds: ["mat-1", "mat-arch"],
        price: 10,
      }),
    ).rejects.toThrow(/Archived materials/);

    await expect(
      createBundle(db, {
        creatorAddress: "GCREATOR",
        title: "Overpriced Pack",
        materialIds: ["mat-1", "mat-2"],
        price: 50,
      }),
    ).rejects.toThrow(/strictly lower/);

    const bundle = await createBundle(db, {
      creatorAddress: "GCREATOR",
      title: "Discounted Pack",
      materialIds: ["mat-1", "mat-2"],
      price: 35,
    });
    expect(bundle._id).toBe("bundle-1");

    const receipt = await purchaseBundle(db, {
      bundleId: "bundle-1",
      buyerAddress: "GBUYER",
      txHash: "tx-123",
    });
    expect(receipt.entitlementCount).toBe(2);
    expect(insertedPurchases.map((p) => p.materialId)).toEqual(["mat-1", "mat-2"]);
  });
});
