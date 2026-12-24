export async function up(db) {
  await db.collection("collections").createIndex(
    { shareSlug: 1 }, { unique: true, sparse: true, name: "collections_share_slug_idx" }
  );
  return { indexes: 1 };
}

export async function down(db) {
  await db.collection("collections").dropIndex("collections_share_slug_idx");
  return { dropped: 1 };
}
