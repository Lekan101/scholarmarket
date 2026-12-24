export const LEGACY_PUBLIC_MATCH = {
  visibility: "public",
  deletedAt: null,
  status: { $exists: false },
};

/**
 * Marks public materials that predate the publish flow as published, so the
 * marketplace's status filter keeps listing them. Materials with any explicit
 * status (for example drafts) are left alone.
 */
export async function up(db) {
  const result = await db.collection("materials").updateMany(
    LEGACY_PUBLIC_MATCH,
    { $set: { status: "published" } },
  );
  return { matched: result.matchedCount, modified: result.modifiedCount };
}

export async function down() {
  // Backfilled statuses are indistinguishable from ones the publish flow wrote.
  return { skipped: true };
}
