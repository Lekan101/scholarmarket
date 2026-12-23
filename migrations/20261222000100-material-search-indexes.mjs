import { MATERIAL_SEARCH_INDEXES } from "../src/lib/backend/schemaContracts.js";

const OLD_TEXT_INDEX = "materials_text_idx";

async function dropIndex(collection, name) {
  try {
    await collection.dropIndex(name);
  } catch (error) {
    // 26: the collection does not exist yet, 27: the index does not.
    if (error?.code === 26 || error?.code === 27) return;
    throw error;
  }
}

/** Adds the catalog search indexes, replacing the title/description text index. */
export async function up(db) {
  const materials = db.collection("materials");
  // A collection can hold only one text index.
  await dropIndex(materials, OLD_TEXT_INDEX);
  for (const { keys, options } of MATERIAL_SEARCH_INDEXES) {
    await materials.createIndex(keys, options);
  }
  return { indexes: MATERIAL_SEARCH_INDEXES.length };
}

export async function down(db) {
  const materials = db.collection("materials");
  for (const { options } of [...MATERIAL_SEARCH_INDEXES].reverse()) {
    await dropIndex(materials, options.name);
  }
  // The override keeps this working for materials saved in the meantime with a
  // `language` MongoDB does not know.
  await materials.createIndex(
    { title: "text", description: "text" },
    { name: OLD_TEXT_INDEX, language_override: "textSearchLanguage" }
  );
  return { dropped: MATERIAL_SEARCH_INDEXES.length };
}
