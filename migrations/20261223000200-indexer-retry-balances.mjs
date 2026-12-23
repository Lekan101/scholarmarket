export async function up(db) {
  await db.collection("dead_letter_events").createIndex({ status: 1, nextAttemptAt: 1 }, { name: "dead_letter_retry_due_idx" });
  await db.collection("purchases").createIndex({ sellerAddress: 1, asset: 1, status: 1 }, { name: "purchase_creator_balance_idx" });
  // A cart transaction can contain several material purchases. Its hash alone
  // must not reject later purchase events in the same transaction.
  try { await db.collection("purchases").dropIndex("chainTxHash_1"); }
  catch (error) { if (![26, 27].includes(error.code)) throw error; }
  await db.collection("purchases").createIndex({ chainTxHash: 1, materialId: 1, buyerAddress: 1 }, { unique: true, sparse: true, name: "purchase_chain_identity_idx" });
  return { indexes: 3 };
}
export async function down(db) {
  await db.collection("dead_letter_events").dropIndex("dead_letter_retry_due_idx");
  await db.collection("purchases").dropIndex("purchase_creator_balance_idx");
  await db.collection("purchases").dropIndex("purchase_chain_identity_idx");
  return { dropped: 3 };
}
