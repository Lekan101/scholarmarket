import { ObjectId } from 'mongodb';
import { getDb } from '@/lib/mongodb';

function intentId(checkoutId) {
  if (checkoutId === null || checkoutId === undefined) return null;
  if (typeof checkoutId === 'object' && checkoutId._id !== undefined) {
    return intentId(checkoutId._id);
  }
  return checkoutId;
}

function idFilter(checkoutId) {
  const id = intentId(checkoutId);
  if (typeof id === 'string' && ObjectId.isValid(id)) {
    return { _id: new ObjectId(id) };
  }
  return { _id: id };
}

/** Load a checkout intent by the id returned from `/api/checkout/initiate`. */
export async function loadCheckoutIntent(checkoutId) {
  const id = intentId(checkoutId);
  if (!id) return null;

  const db = await getDb();
  return db.collection('checkout_intents').findOne(idFilter(id));
}

/** Find the intent that produced a given `Memo.hash` value. */
export async function findCheckoutIntentByMemo(memoHash) {
  if (!memoHash) return null;
  const db = await getDb();
  return db.collection('checkout_intents').findOne({ checkoutMemo: String(memoHash).toLowerCase() });
}

/** Mark an intent as settled once its payment has been reconciled. */
export async function settleCheckoutIntent(checkoutId, payment = {}) {
  const db = await getDb();
  return db.collection('checkout_intents').updateOne(idFilter(checkoutId), {
    $set: {
      status: 'completed',
      settledAt: payment.settledAt || new Date(),
      transactionHash: payment.transactionHash || null,
    },
  });
}
