import { ObjectId } from 'mongodb';
import { enqueueSideEffect } from './outbox';

export const MATERIAL_REVISION_FANOUT_BATCH_SIZE = 200;
export const COMPLETED_PURCHASE_STATUSES = ['confirmed', 'settled', 'completed'];

function cursorQuery(after) {
  if (!after) return {};
  return { _id: { $gt: ObjectId.isValid(after) ? new ObjectId(after) : after } };
}

export async function fanoutMaterialRevision(db, payload) {
  const { materialId, material, revision, after } = payload;
  const query = {
    materialId,
    status: { $in: COMPLETED_PURCHASE_STATUSES },
    ...cursorQuery(after),
  };
  const purchases = await db.collection('purchases')
    .find(query)
    .project({ _id: 1, buyerAddress: 1, userEmail: 1 })
    .sort({ _id: 1 })
    .limit(MATERIAL_REVISION_FANOUT_BATCH_SIZE)
    .toArray();

  const emails = new Set();
  const addresses = new Set();
  for (const purchase of purchases) {
    if (purchase.userEmail) emails.add(String(purchase.userEmail).toLowerCase());
    if (purchase.buyerAddress && !purchase.userEmail) addresses.add(String(purchase.buyerAddress).toLowerCase());
  }

  if (addresses.size) {
    const users = await db.collection('users').find({
      $or: [...addresses].flatMap((address) => [
        { walletAddress: address },
        { walletAddressLower: address.toLowerCase() },
      ]),
    }).project({ email: 1 }).toArray();
    for (const user of users) if (user.email) emails.add(String(user.email).toLowerCase());
  }

  for (const email of emails) {
    await enqueueSideEffect({
      db,
      sourceAggregate: 'material',
      sourceId: materialId,
      dedupeKey: `material-revision:${materialId}:${email}`,
      intent: {
        type: 'email',
        channel: 'material_revision',
        payload: { email, material, revision },
      },
    });
  }

  if (purchases.length === MATERIAL_REVISION_FANOUT_BATCH_SIZE) {
    const cursor = String(purchases.at(-1)._id);
    await enqueueSideEffect({
      db,
      sourceAggregate: 'material',
      sourceId: materialId,
      dedupeKey: `material-revision-fanout:${materialId}:${cursor}`,
      intent: {
        type: 'material_revision_fanout',
        payload: { materialId, material, revision, after: cursor },
      },
    });
  }
}
