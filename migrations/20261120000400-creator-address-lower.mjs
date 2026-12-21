/**
 * Backfill creatorAddressLower on the materials collection and create the
 * compound index used by the following feed query.
 *
 * creatorAddressLower = lowercase( userAddress ?? ownerAddress )
 *
 * The index { creatorAddressLower: 1, status: 1, publishedAt: -1, _id: -1 }
 * lets /api/following/feed do an IXSCAN instead of a full collection scan.
 */

const BATCH = 500;

export async function up(db) {
  const materials = db.collection("materials");

  // Backfill in batches to avoid holding a large cursor open.
  let processed = 0;
  let lastId = null;

  while (true) {
    const filter = {
      creatorAddressLower: { $exists: false },
      $or: [{ userAddress: { $exists: true } }, { ownerAddress: { $exists: true } }],
    };
    if (lastId) filter._id = { $gt: lastId };

    const batch = await materials
      .find(filter)
      .sort({ _id: 1 })
      .limit(BATCH)
      .project({ _id: 1, userAddress: 1, ownerAddress: 1 })
      .toArray();

    if (batch.length === 0) break;

    const ops = batch.map((doc) => ({
      updateOne: {
        filter: { _id: doc._id },
        update: {
          $set: {
            creatorAddressLower: String(doc.userAddress || doc.ownerAddress || "").toLowerCase(),
          },
        },
      },
    }));

    await materials.bulkWrite(ops, { ordered: false });
    processed += batch.length;
    lastId = batch[batch.length - 1]._id;
  }

  // Create the compound index for feed queries.
  await materials.createIndex(
    { creatorAddressLower: 1, status: 1, publishedAt: -1, _id: -1 },
    { name: "materials_feed_idx", background: true, sparse: true }
  );

  return { backfilled: processed };
}

export async function down(db) {
  try {
    await db.collection("materials").dropIndex("materials_feed_idx");
  } catch (err) {
    if (err?.codeName !== "IndexNotFound" && err?.code !== 27) throw err;
  }
  // We do not unset creatorAddressLower — removing data in a down migration
  // is risky; the field is benign if the index no longer exists.
  return { dropped: "materials_feed_idx" };
}
