import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { MongoClient } from "mongodb";
import { MongoMemoryServer } from "mongodb-memory-server";

import { searchMaterials } from "../../src/lib/backend/materialSearch.js";
import { up as createIndexes } from "../../migrations/20261120000100-indexes.mjs";
import { down, up } from "../../migrations/20261222000100-material-search-indexes.mjs";

let server;
let client;
let db;

function material(title, fields = {}) {
  return {
    title,
    description: "",
    subject: "biology",
    category: "science",
    price: 4,
    status: "published",
    visibility: "public",
    deletedAt: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    ...fields,
  };
}

const MATERIALS = [
  material("Cell Biology Basics", { tags: ["cells"], price: 0 }),
  material("Notes on plants", { description: "Cell walls and biology of leaves", price: 5 }),
  material("Organic Chemistry", { subject: "chemistry", price: 12, language: "Yoruba" }),
  material("World History", { subject: "history", category: "humanities", price: 80, tags: ["empires"] }),
  material("Hidden biology draft", { visibility: "private" }),
  material("Deleted biology notes", { deletedAt: new Date() }),
  material("Unreviewed biology outline", { status: "draft" }),
];

const search = (params, options = {}) =>
  searchMaterials(db, new URLSearchParams(params), { page: 1, pageSize: 12, ...options });
const titles = ({ items }) => items.map((item) => item.title);

before(async () => {
  server = await MongoMemoryServer.create({ instance: { launchTimeout: 60_000 } });
  client = await MongoClient.connect(server.getUri());
  db = client.db("material-search");
  // Existing deployments have the text index this migration replaces. The first
  // index migration must still work for them.
  await db
    .collection("materials")
    .createIndex({ title: "text", description: "text" }, { name: "materials_text_idx" });
  await createIndexes(db);
  await up(db);
  await db.collection("materials").insertMany(MATERIALS);
});

after(async () => {
  await client?.close();
  await server?.stop();
});

test("search requires every word and ranks title matches first", async () => {
  const result = await search({ search: "biology cell" });
  assert.equal(result.searchMode, "text");
  assert.deepEqual(titles(result), ["Cell Biology Basics", "Notes on plants"]);
  assert.equal("searchScore" in result.items[0], false);
});

test("search covers tags and keeps hidden and deleted materials out", async () => {
  assert.deepEqual(titles(await search({ search: "empires" })), ["World History"]);
  assert.equal((await search({ search: "draft" })).total, 0);
  assert.equal((await search({ search: "deleted" })).total, 0);
  assert.equal((await search({ search: "unreviewed" })).total, 0);
});

test("partial and misspelled words are replaced by the closest word in the catalog", async () => {
  for (const typo of ["chemis", "chemstry", "chemisttry", "chemixtry", "chemsitry"]) {
    const result = await search({ search: typo });
    assert.equal(result.searchMode, "fuzzy", typo);
    assert.deepEqual(titles(result), ["Organic Chemistry"], typo);
  }
  assert.deepEqual(titles(await search({ search: "orgnic chemis" })), ["Organic Chemistry"]);
  assert.equal((await search({ search: "astronomy" })).total, 0);
});

test("operators and regex characters in the query are plain text", async () => {
  assert.deepEqual(titles(await search({ search: "-history" })), ["World History"]);
  assert.equal((await search({ search: '"' })).total, 4);
  assert.equal((await search({ search: "(.*)[" })).total, 0);
});

test("facets count every material that matches the active filters", async () => {
  const all = await search({}, { pageSize: 1 });
  assert.equal(all.items.length, 1);
  assert.equal(all.total, 4);
  assert.deepEqual(all.facets.subjects, [
    { value: "biology", count: 2 },
    { value: "chemistry", count: 1 },
    { value: "history", count: 1 },
  ]);
  assert.deepEqual(all.facets.categories, [
    { value: "science", count: 3 },
    { value: "humanities", count: 1 },
  ]);
  assert.deepEqual(all.facets.priceBrackets, [
    { min: 0, max: 5, count: 1 },
    { min: 5, max: 10, count: 1 },
    { min: 10, max: 25, count: 1 },
    { min: 25, max: 50, count: 0 },
    { min: 50, max: null, count: 1 },
  ]);

  const filtered = await search({ search: "biology", maxPrice: "4" });
  assert.deepEqual(filtered.facets.subjects, [{ value: "biology", count: 1 }]);
  assert.equal(filtered.facets.priceBrackets.reduce((sum, { count }) => sum + count, 0), 1);
});

test("pages do not overlap when the sort key ties", async () => {
  const seen = [];
  for (const page of [1, 2, 3, 4]) seen.push(...titles(await search({}, { page, pageSize: 1 })));
  assert.equal(new Set(seen).size, 4);
});

test("the query is timed and logged", async () => {
  const entries = [];
  const log = (fields, message) => entries.push({ ...fields, message });
  await search({ search: "biology" }, { logger: { info: log, warn: log } });
  assert.equal(entries.length, 1);
  assert.equal(entries[0].message, "Material search executed");
  assert.equal(typeof entries[0].durationMs, "number");
  assert.equal(entries[0].total, 2);
});

test("the migration can be undone and repeated, and search survives without the index", async () => {
  const names = async () => (await db.collection("materials").indexes()).map((index) => index.name);

  await down(db);
  assert.ok((await names()).includes("materials_text_idx"));
  await db.collection("materials").dropIndex("materials_text_idx");
  const result = await search({ search: "chemistry" });
  assert.equal(result.searchMode, "regex");
  assert.deepEqual(titles(result), ["Organic Chemistry"]);

  await up(db);
  await up(db);
  const after = await names();
  assert.equal(after.includes("materials_text_idx"), false);
  for (const name of [
    "materials_subject_price_created_idx",
    "materials_creator_status_idx",
    "materials_search_text_idx",
  ]) {
    assert.ok(after.includes(name), name);
  }
});
