import { createHash } from 'node:crypto';

/**
 * Checkout intents are keyed by their Mongo ObjectId. Use one canonical
 * string representation everywhere so build-xdr, verification and the
 * indexer derive the same hash memo.
 */
export function checkoutIdString(checkoutId) {
  if (checkoutId === null || checkoutId === undefined) return '';
  if (typeof checkoutId === 'object' && checkoutId._id !== undefined) {
    return checkoutIdString(checkoutId._id);
  }
  if (typeof checkoutId === 'string') return checkoutId.trim();
  if (typeof checkoutId.toString === 'function') return checkoutId.toString().trim();
  return String(checkoutId).trim();
}

/** SHA-256 hex digest used as the Stellar `Memo.hash` value. */
export function checkoutMemoHash(checkoutId) {
  const id = checkoutIdString(checkoutId);
  if (!id) throw new Error('checkoutId is required to build a checkout memo');
  return createHash('sha256').update(id).digest('hex');
}

/** Create the Stellar SDK memo for an intent. Lazily loaded to keep this module dependency-light. */
export async function createCheckoutMemo(checkoutId) {
  const { Memo } = await import('@stellar/stellar-sdk');
  return Memo.hash(checkoutMemoHash(checkoutId));
}

/**
 * Normalize memo values from the SDK (`value` is hex), Horizon (hash memos
 * are base64) or a stored intent (hex) into a comparable hex string.
 */
export function normalizeCheckoutMemo(memo, memoType) {
  const raw = memo && typeof memo === 'object' && memo.value !== undefined
    ? memo.value
    : memo;

  if (raw === null || raw === undefined) return null;
  if (Buffer.isBuffer(raw)) return raw.toString('hex');

  const text = String(raw).trim();
  if (memoType === 'hash' && /^[A-Za-z0-9+/]{43}=$/.test(text)) {
    return Buffer.from(text, 'base64').toString('hex');
  }
  return text.toLowerCase().replace(/^0x/, '');
}

/** Compare an SDK/Horizon memo against the memo expected for an intent. */
export function memoMatchesCheckout(memo, checkoutId, memoType) {
  const expected = checkoutMemoHash(checkoutId);
  return normalizeCheckoutMemo(memo, memoType) === expected;
}
