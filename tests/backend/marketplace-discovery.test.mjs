import assert from "node:assert/strict";
import test from "node:test";

import {
  buildMarketplaceDiscoveryQuery,
  buildMarketplaceSort,
} from "../../src/lib/backend/marketplaceDiscovery.js";

function params(input) {
  return new URLSearchParams(input);
}

test("buildMarketplaceDiscoveryQuery combines all discovery filters", () => {
  const query = buildMarketplaceDiscoveryQuery(
    params({
      search: "cell biology",
      subject: "biology",
      level: "advanced",
      contentType: "pdf",
      minPrice: "2",
      maxPrice: "10",
      licenseType: "creative-commons",
      minRating: "4",
      newest: "30d",
    }),
    { now: new Date("2026-06-25T00:00:00.000Z") }
  );

  assert.equal(query.visibility, "public");
  assert.equal(query.subject, "biology");
  assert.equal(query.level, "advanced");
  assert.deepEqual(query.price, { $gte: 2, $lte: 10 });
  assert.equal(query.usageRights, "Creative Commons");
  assert.deepEqual(query.rating, { $gte: 4 });
  assert.deepEqual(query.createdAt, { $gte: new Date("2026-05-26T00:00:00.000Z") });
  assert.equal(query.$and.length, 2);
  assert.ok(query.$and[0].$or.some((condition) => condition.title));
  assert.ok(query.$and[1].$or.some((condition) => condition.fileType));
});

test("buildMarketplaceDiscoveryQuery ignores invalid numeric filters", () => {
  const query = buildMarketplaceDiscoveryQuery(
    params({
      minPrice: "free",
      maxPrice: "",
      minRating: "stars",
    })
  );

  assert.equal(query.price, undefined);
  assert.equal(query.rating, undefined);
});

test("buildMarketplaceDiscoveryQuery escapes regex metacharacters and caps search length", () => {
  const query = buildMarketplaceDiscoveryQuery(
    params({ search: "a.b*(c)[d]\\?$".repeat(30) })
  );
  const searchClauses = query.$and[0].$or;

  assert.equal(searchClauses.length, 5);

  const escaped = buildMarketplaceDiscoveryQuery(params({ search: "a.b*[c]" }));
  assert.ok(escaped.$and[0].$or.every((clause) => {
    const pattern = Object.values(clause)[0].source;
    return pattern.includes("\\.") && pattern.includes("\\*") && pattern.includes("\\[") && pattern.includes("\\]");
  }));
});

test("buildMarketplaceSort falls back to newest for unknown sort keys", () => {
  assert.deepEqual(buildMarketplaceSort("unexpected"), { createdAt: -1 });
});

test("buildMarketplaceSort supports newest, rating, popular, and price order", () => {
  assert.deepEqual(buildMarketplaceSort("newest"), { createdAt: -1 });
  assert.deepEqual(buildMarketplaceSort("rating_desc"), { rating: -1, createdAt: -1 });
  assert.deepEqual(buildMarketplaceSort("popular"), { likes: -1, rating: -1, createdAt: -1 });
  assert.deepEqual(buildMarketplaceSort("price_asc"), { price: 1, createdAt: -1 });
  assert.deepEqual(buildMarketplaceSort("price_desc"), { price: -1, createdAt: -1 });
});

test("buildMarketplaceDiscoveryQuery only lists published materials", () => {
  for (const [input, options] of [
    [{}, {}],
    [{ search: "cell biology" }, {}],
    [{ search: "biology" }, { searchMode: "text" }],
    [{ subject: "biology", minPrice: "1", contentType: "pdf", newest: "7d" }, {}],
  ]) {
    const query = buildMarketplaceDiscoveryQuery(params(input), options);
    assert.equal(query.status, "published");
    assert.equal(query.visibility, "public");
    assert.equal(query.deletedAt, null);
  }
});

test("publish-legacy-public-materials migration backfills only status-less public materials", async () => {
  const { up, down, LEGACY_PUBLIC_MATCH } = await import(
    "../../migrations/20261223000100-publish-legacy-public-materials.mjs"
  );
  const calls = [];
  const db = {
    collection(name) {
      return {
        async updateMany(filter, update) {
          calls.push({ name, filter, update });
          return { matchedCount: 3, modifiedCount: 3 };
        },
      };
    },
  };

  assert.deepEqual(await up(db), { matched: 3, modified: 3 });
  assert.deepEqual(calls, [
    {
      name: "materials",
      filter: { visibility: "public", deletedAt: null, status: { $exists: false } },
      update: { $set: { status: "published" } },
    },
  ]);
  assert.deepEqual(LEGACY_PUBLIC_MATCH, calls[0].filter);
  assert.deepEqual(await down(), { skipped: true });
});
