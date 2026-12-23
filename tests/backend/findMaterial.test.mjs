import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { findMaterial } from "../../src/lib/checkout/discountVerifier.js";
import { marketplaceListings } from "../../src/lib/marketplace/listings.js";

function dbWithMaterials(materials) {
  return {
    collection(name) {
      assert.equal(name, "materials");
      return {
        async findOne(query) {
          return materials.find((m) => String(m._id) === String(query._id)) || null;
        },
      };
    },
  };
}

describe("findMaterial", () => {
  it("returns the material stored in MongoDB", async () => {
    const db = dbWithMaterials([
      { _id: "material-1", title: "Calculus Notes", price: 10, userAddress: "GCREATOR1" },
    ]);

    assert.deepEqual(await findMaterial("material-1", db), {
      id: "material-1",
      title: "Calculus Notes",
      price: 10,
      userAddress: "GCREATOR1",
      creatorAddress: "GCREATOR1",
    });
  });

  it("returns null for a material only present in the demo listings", async () => {
    const demoId = marketplaceListings[0].id;
    assert.equal(await findMaterial(demoId, dbWithMaterials([])), null);
  });

  it("returns null for an unknown material", async () => {
    assert.equal(await findMaterial("missing", dbWithMaterials([])), null);
  });

  it("propagates database errors instead of falling back to demo data", async () => {
    const db = {
      collection() {
        return {
          async findOne() {
            throw new Error("connection refused");
          },
        };
      },
    };
    await assert.rejects(() => findMaterial(marketplaceListings[0].id, db), /connection refused/);
  });

  it("returns null without a material id", async () => {
    assert.equal(await findMaterial("", dbWithMaterials([])), null);
  });
});
