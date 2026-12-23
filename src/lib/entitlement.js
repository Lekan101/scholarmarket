// Relative imports so the standalone indexer script (plain Node, no `@/` alias)
// can load this module for refund revocation.
import { Account, Contract, TransactionBuilder, nativeToScVal, scValToNative, xdr } from '@stellar/stellar-sdk';
import { ObjectId } from 'mongodb';
import { NETWORK_PASSPHRASE } from './config/chain.js';
import { getDb } from './mongodb.js';
import { PURCHASE_MANAGER_CONTRACT_ID, STELLAR_RPC_URL } from './config/chain.js';
import { isCompletedPurchaseStatus, normalizeBuyerAddress } from './purchases/access.js';

async function getCachedEntitlement(db, materialId, buyerAddress) {
  return db.collection('entitlement_cache').findOne({
    materialId,
    buyerAddress: buyerAddress.toLowerCase(),
  });
}

async function setCachedEntitlement(db, materialId, buyerAddress, active, source = 'chain') {
  await db.collection('entitlement_cache').updateOne(
    { materialId, buyerAddress: buyerAddress.toLowerCase() },
    {
      $set: {
        materialId,
        buyerAddress: buyerAddress.toLowerCase(),
        active,
        source: active ? source : `${source}-miss`,
        updatedAt: new Date(),
      },
      $setOnInsert: { createdAt: new Date() },
    },
    { upsert: true }
  );
}

async function checkChainEntitlement(materialId, buyerAddress) {
  if (!PURCHASE_MANAGER_CONTRACT_ID || !STELLAR_RPC_URL) return null;

  try {
    const body = {
      jsonrpc: '2.0',
      id: 1,
      method: 'simulateTransaction',
      params: {
        transaction: await buildHasEntitlementXdr(materialId, buyerAddress),
      },
    };

    const res = await fetch(STELLAR_RPC_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8_000),
    });

    const payload = await res.json();
    if (payload.error) return null;

    const retval = payload.result?.results?.[0]?.xdr;
    if (!retval) return null;

    return decodeBoolean(retval);
  } catch {
    return null;
  }
}

/**
 * Check the on-chain settlement state for a purchase.
 * Returns the settlement state string or null if unavailable.
 *
 * Settlement states: Pending, Released, Disputed, Refunded, Expired
 */
async function checkChainSettlementState(purchaseId, buyerAddress) {
  if (!PURCHASE_MANAGER_CONTRACT_ID || !STELLAR_RPC_URL) return null;

  try {
    const body = {
      jsonrpc: '2.0',
      id: 1,
      method: 'simulateTransaction',
      params: {
        transaction: buildSettlementStateXdr(purchaseId, buyerAddress),
      },
    };

    const res = await fetch(STELLAR_RPC_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8_000),
    });

    const payload = await res.json();
    if (payload.error) return null;

    const retval = payload.result?.results?.[0]?.xdr;
    if (!retval) return null;

    return decodeSettlementState(retval);
  } catch {
    return null;
  }
}

function readOnlyCall(buyerAddress, method, args) {
  return new TransactionBuilder(new Account(buyerAddress.toUpperCase(), "0"), { fee: "100", networkPassphrase: NETWORK_PASSPHRASE })
    .addOperation(new Contract(PURCHASE_MANAGER_CONTRACT_ID).call(method, ...args)).setTimeout(30).build().toXDR();
}

async function buildHasEntitlementXdr(materialId, buyerAddress) {
  let chainId = materialId;
  if (ObjectId.isValid(materialId)) {
    const db = await getDb();
    const material = await db.collection("materials").findOne({ _id: new ObjectId(materialId) });
    chainId = material?.materialId;
  }
  if (!/^[a-fA-F0-9]{64}$/.test(chainId || "")) throw new Error("Material has no on-chain identifier");
  return readOnlyCall(buyerAddress, "has_entitlement", [nativeToScVal(Buffer.from(chainId, "hex"), { type: "bytes" }), nativeToScVal(buyerAddress.toUpperCase(), { type: "address" })]);
}

function buildSettlementStateXdr(purchaseId, buyerAddress) {
  if (!/^\d+$/.test(String(purchaseId))) throw new Error("Invalid on-chain purchase ID");
  return readOnlyCall(buyerAddress, "get_settlement_state", [nativeToScVal(BigInt(purchaseId), { type: "u64" })]);
}

export function decodeBoolean(encoded) {
  return scValToNative(xdr.ScVal.fromXDR(encoded, "base64")) === true;
}

export function decodeSettlementState(encoded) {
  const value = scValToNative(xdr.ScVal.fromXDR(encoded, "base64"));
  const state = Array.isArray(value) ? value[0] : value;
  return ["Pending", "Released", "Disputed", "Refunded", "Expired"].includes(state) ? state : null;
}

/**
 * Create an entitlement record for a buyer after a successful purchase.
 * Writes to the entitlement_cache collection for fast subsequent lookups.
 *
 * @param {object} db - MongoDB database instance (optional; will be fetched if omitted)
 * @param {string} materialId - The material identifier
 * @param {string} buyerAddress - The buyer's Stellar public key
 * @param {object} [purchaseData] - Optional purchase metadata to store
 * @param {string} [purchaseData.purchaseId] - The purchase record ID
 * @param {string} [purchaseData.transactionHash] - On-chain transaction hash
 * @param {string} [purchaseData.amount] - Purchase amount
 * @param {string} [purchaseData.asset] - Payment asset code
 * @returns {Promise<{success: boolean, source: string}>}
 */
export async function createEntitlement(materialId, buyerAddress, purchaseData = {}) {
  if (!materialId || !buyerAddress) {
    return { success: false, source: 'invalid-params' };
  }

  const db = await getDb();
  const normalised = buyerAddress.toLowerCase();

  const entry = {
    materialId,
    buyerAddress: normalised,
    active: true,
    source: 'purchase-api',
    purchaseId: purchaseData.purchaseId || null,
    transactionHash: purchaseData.transactionHash || null,
    amount: purchaseData.amount || null,
    asset: purchaseData.asset || null,
    settlementState: 'Pending',
    updatedAt: new Date(),
    createdAt: new Date(),
  };

  await db.collection('entitlement_cache').updateOne(
    { materialId, buyerAddress: normalised },
    { $set: entry },
    { upsert: true }
  );

  return { success: true, source: 'purchase-api' };
}

/**
 * Revoke (deactivate) an entitlement.
 *
 * @param {string} materialId - The material identifier
 * @param {string} buyerAddress - The buyer's wallet address
 * @returns {Promise<{success: boolean}>}
 */
export async function revokeEntitlement(materialId, buyerAddress) {
  if (!materialId || !buyerAddress) {
    return { success: false };
  }

  const db = await getDb();
  const normalised = buyerAddress.toLowerCase();

  await db.collection('entitlement_cache').updateOne(
    { materialId, buyerAddress: normalised },
    {
      $set: {
        active: false,
        source: 'revoked',
        settlementState: 'Refunded',
        updatedAt: new Date(),
      },
      $setOnInsert: {
        materialId,
        buyerAddress: normalised,
        createdAt: new Date(),
      },
    },
    { upsert: true }
  );

  return { success: true };
}

/**
 * Revoke an entitlement in response to an on-chain `purchase.refunded` event.
 *
 * Idempotent: the refund event id is recorded on the cache entry, so replaying
 * the same ledger range leaves the entry untouched and reports
 * `alreadyApplied: true`, letting callers skip downstream side effects
 * (e.g. the refund email).
 *
 * @param {object} db - MongoDB database instance
 * @param {object} refund
 * @param {string} refund.materialId - The material identifier
 * @param {string} refund.buyerAddress - The buyer's Stellar public key
 * @param {string} refund.refundEventId - Stable id of the refund event
 * @param {string|null} [refund.purchaseId] - On-chain purchase id
 * @param {string|null} [refund.transactionHash] - Refund transaction hash
 * @param {Date} [refund.now]
 * @returns {Promise<{success: boolean, alreadyApplied: boolean}>}
 */
export async function revokeEntitlementForRefund(db, {
  materialId,
  buyerAddress,
  refundEventId,
  purchaseId = null,
  transactionHash = null,
  chainLedger = null,
  now = new Date(),
}) {
  if (!materialId || !buyerAddress || !refundEventId) {
    return { success: false, alreadyApplied: false };
  }

  const normalised = buyerAddress.toLowerCase();
  const collection = db.collection('entitlement_cache');
  const existing = await collection.findOne({ materialId, buyerAddress: normalised });

  if (existing && existing.refundEventId === refundEventId && existing.active === false) {
    return { success: true, alreadyApplied: true };
  }

  await collection.updateOne(
    { materialId, buyerAddress: normalised },
    {
      $set: {
        materialId,
        buyerAddress: normalised,
        active: false,
        source: 'chain-refunded',
        settlementState: 'Refunded',
        refundEventId,
        refundPurchaseId: purchaseId,
        refundTxHash: transactionHash,
        ...(chainLedger ? { chainLedger } : {}),
        revokedAt: now,
        updatedAt: now,
      },
      $setOnInsert: { createdAt: now },
    },
    { upsert: true }
  );

  return { success: true, alreadyApplied: false };
}

export async function verifyEntitlement(materialId, buyerAddress) {
  if (!materialId || !buyerAddress) {
    return { hasAccess: false, source: 'invalid-params' };
  }

  const db = await getDb();
  const normalised = normalizeBuyerAddress(buyerAddress);

  // Check cache first
  const cached = await getCachedEntitlement(db, materialId, normalised);
  if (cached) {
    // If cache says active, verify it hasn't been refunded on-chain
    if (cached.active) {
      // If we have a purchaseId, check settlement state on-chain
      if (cached.purchaseId) {
        const settlementState = await checkChainSettlementState(cached.purchaseId, buyerAddress);
        if (settlementState === 'Refunded') {
          // Cache is stale — entitlement was revoked on-chain
          await setCachedEntitlement(db, materialId, normalised, false, 'chain-refunded');
          return { hasAccess: false, source: 'chain-refunded' };
        }
        // Update cached settlement state
        if (settlementState && settlementState !== cached.settlementState) {
          await db.collection('entitlement_cache').updateOne(
            { materialId, buyerAddress: normalised },
            { $set: { settlementState, updatedAt: new Date() } }
          );
        }
      }
      return { hasAccess: true, source: 'cache' };
    }
    // Cache says inactive — check if on-chain says otherwise
    const onChain = await checkChainEntitlement(materialId, buyerAddress);
    if (onChain === true) {
      await setCachedEntitlement(db, materialId, normalised, true, 'chain');
      return { hasAccess: true, source: 'chain' };
    }
    return { hasAccess: false, source: 'cache-inactive' };
  }

  // No cache — check purchases collection
  const purchase = await db.collection('purchases').findOne({
    materialId,
    buyerAddress: normalised,
  });

  if (purchase && isCompletedPurchaseStatus(purchase.status)) {
    // Check if purchase has been refunded
    if (purchase.settlementState === 'Refunded') {
      await setCachedEntitlement(db, materialId, normalised, false, 'purchases-db-refunded');
      return { hasAccess: false, source: 'purchases-db-refunded' };
    }

    // Check on-chain settlement state if we have a purchaseId
    if (purchase.purchaseId) {
      const settlementState = await checkChainSettlementState(purchase.chainPurchaseId || purchase.purchaseId, buyerAddress);
      if (settlementState === 'Refunded') {
        await setCachedEntitlement(db, materialId, normalised, false, 'chain-refunded');
        return { hasAccess: false, source: 'chain-refunded' };
      }
    }

    await setCachedEntitlement(db, materialId, normalised, true, 'purchases-db');
    return { hasAccess: true, source: 'purchases-db' };
  }

  // Fall back to on-chain check
  const onChain = await checkChainEntitlement(materialId, buyerAddress);
  if (onChain === true) {
    await setCachedEntitlement(db, materialId, normalised, true, 'chain');
    return { hasAccess: true, source: 'chain' };
  }

  return { hasAccess: false, source: 'not-found' };
}

export function requireEntitlement(handler, getMaterialId) {
  return async function protectedHandler(request, context) {
    const { searchParams } = new URL(request.url);
    const buyerAddress = searchParams.get('buyerAddress') ?? '';
    const materialId =
      typeof getMaterialId === 'function'
        ? getMaterialId(request, context)
        : searchParams.get('materialId') ?? '';

    if (!buyerAddress || !materialId) {
      const { NextResponse } = await import('next/server');
      return NextResponse.json(
        { error: 'Missing buyerAddress or materialId' },
        { status: 400 }
      );
    }

    const { hasAccess, source } = await verifyEntitlement(
      materialId,
      buyerAddress
    );

    if (!hasAccess) {
      const { NextResponse } = await import('next/server');
      return NextResponse.json(
        {
          error: 'Unlicensed Access',
          detail:
            'You do not hold an active entitlement for this material. Please purchase it first.',
        },
        { status: 403 }
      );
    }

    return handler(request, context, { materialId, buyerAddress, source });
  };
}