import { COLLECTIONS } from "../backend/schemaContracts.js";
import { nativeToScVal } from "@stellar/stellar-sdk";
import { parseContractEvent } from "./eventParser.js";
import { revokeEntitlementForRefund } from "../entitlement.js";
import { logger } from "../logger.js";


function duplicateKey(error) {
  return error?.code === 11000;
}

export function eventId(event) {
  return (
    event.id ||
    event.eventId ||
    [event.ledger, event.transactionHash || event.txHash, event.topic, event.index]
      .filter(Boolean)
      .join(":")
  );
}

export async function applyIndexedEvent(db, event, { now = new Date(), enqueue = defaultEnqueue } = {}) {
  if (!event || typeof event.materialId !== "string" || !event.materialId) throw new Error("Indexed event is missing materialId");
  if (event.type !== "material.registered" && !event.buyerAddress) throw new Error("Indexed event is missing buyerAddress");
  const id = eventId(event);
  if (!id) {
    throw new Error("Indexed event is missing a stable id");
  }

  try {
    await db.collection(COLLECTIONS.syncEvents).insertOne({
      _id: id,
      type: event.type,
      source: event.source || "stellar",
      raw: event,
      createdAt: now,
    });
  } catch (error) {
    if (duplicateKey(error)) {
      const existing = await db.collection(COLLECTIONS.syncEvents).findOne({ _id: id });
      if (existing?.appliedAt) return { eventId: id, skipped: true };
      var alreadyIndexed = true;
    } else {
      throw error;
    }
  }

  if (event.type === "material.registered") {
    await db.collection(COLLECTIONS.materials).updateOne(
      { materialId: event.materialId },
      {
        $set: {
          materialId: event.materialId,
          chainContractId: event.contractId || null,
          chainLedger: event.ledger || null,
          chainTxHash: event.transactionHash || event.txHash || null,
          syncStatus: "indexed",
          ...(event.creatorAddress ? { userAddress: event.creatorAddress } : {}),
          updatedAt: now,
        },
        $setOnInsert: {
          createdAt: now,
          visibility: "public",
        },
      },
      { upsert: true }
    );
  }

  if (event.type === "purchase.completed") {
    const buyerAddress = String(event.buyerAddress || "").toLowerCase();

    // Horizon recovery events carry the transaction memo. Resolve the intent
    // before granting access so an arbitrary payment cannot be replayed as a
    // completed purchase.
    let checkoutIntent = null;
    const checkoutMemo = event.checkoutMemo ? String(event.checkoutMemo).toLowerCase() : null;
    if (checkoutMemo && /^[a-f0-9]{64}$/.test(checkoutMemo)) {
      checkoutIntent = await db.collection("checkout_intents").findOne({ checkoutMemo });
      if (!checkoutIntent) {
        logger.warn({ checkoutMemo, txHash: event.transactionHash }, "Indexed payment memo has no checkout intent");
        return { eventId: id, skipped: true };
      }
      const intentBuyer = String(checkoutIntent.buyerAddress || "").toLowerCase();
      if (intentBuyer && intentBuyer !== buyerAddress) {
        logger.warn({ txHash: event.transactionHash }, "Indexed payment buyer does not match checkout intent");
        return { eventId: id, skipped: true };
      }
      if (
        checkoutIntent.totalAmount != null &&
        event.amount != null &&
        Number(checkoutIntent.totalAmount) !== Number(event.amount)
      ) {
        logger.warn({ txHash: event.transactionHash }, "Indexed payment amount does not match checkout intent");
        return { eventId: id, skipped: true };
      }
    }

    const materialId = event.materialId || checkoutIntent?.materialId;
    if (!materialId) {
      logger.warn({ txHash: event.transactionHash }, "Indexed purchase has no materialId");
      return { eventId: id, skipped: true };
    }

    const existingPurchase = await db.collection(COLLECTIONS.purchases).findOne({
      materialId,
      buyerAddress,
    });
    // On replay, a completion event for a purchase that was later refunded
    // must not re-grant access.
    if (
      existingPurchase?.status === "refunded" &&
      event.purchaseId != null &&
      existingPurchase.refundedChainPurchaseId === event.purchaseId
    ) {
      return { eventId: id, skipped: !!alreadyIndexed };
    }

    await db.collection(COLLECTIONS.purchases).updateOne(
      { materialId, buyerAddress },
      {
        $set: {
          materialId,
          buyerAddress,
          sellerAddress: event.sellerAddress || null,
          chainTxHash: event.transactionHash || event.txHash || null,
          chainPurchaseId: event.purchaseId ?? null,
          amount: event.amount || null,
          ...(event.sellerNetAmount != null ? { sellerNetAmount: event.sellerNetAmount } : {}),
          asset: event.asset || null,
          checkoutId: checkoutIntent ? String(checkoutIntent.checkoutId || checkoutIntent._id) : null,
          checkoutMemo: checkoutMemo || null,
          status: "settled",
          updatedAt: now,
        },
        $setOnInsert: { createdAt: now },
      },
      { upsert: true }
    );

    if (checkoutIntent) {
      await db.collection("checkout_intents").updateOne(
        { _id: checkoutIntent._id },
        {
          $set: {
            status: "completed",
            settledAt: now,
            transactionHash: event.transactionHash || event.txHash || null,
          },
        }
      );
    }

    await db.collection(COLLECTIONS.entitlementCache).updateOne(
      { materialId, buyerAddress },
      {
        $set: {
          materialId,
          buyerAddress,
          active: true,
          source: "stellar",
          purchaseId: event.purchaseId ?? null,
          chainLedger: event.ledger || null,
          chainTxHash: event.transactionHash || event.txHash || null,
          updatedAt: now,
        },
        $setOnInsert: { createdAt: now },
      },
      { upsert: true }
    );

    const purchase = await db.collection(COLLECTIONS.purchases).findOne({
      materialId,
      buyerAddress,
    });
    if (purchase) {
      await enqueue({
        db, dedupeKey: `receipt:${event.contractId || "stellar"}:${event.purchaseId || event.transactionHash || id}`,
        sourceAggregate: "purchase", sourceId: String(purchase._id),
        intent: { type: "email", channel: "purchase_receipt", payload: { source: "indexer", purchaseId: purchase._id } },
      });
    }
    await updateCreatorBalance(db, event, now);

    await invalidateAnalyticsForEvent(db, event);
  }

  if (event.type === "purchase.refunded") {
    await applyRefundEvent(db, event, id, { now, enqueue });
  }

  if (event.type === "license.granted" || event.type === "license.revoked") {
    const buyerAddress = String(event.buyerAddress).toLowerCase();
    const cached = await db.collection(COLLECTIONS.entitlementCache).findOne({ materialId: event.materialId, buyerAddress });
    if (!cached?.chainLedger || !event.ledger || event.ledger >= cached.chainLedger) {
      await db.collection(COLLECTIONS.entitlementCache).updateOne({ materialId: event.materialId, buyerAddress }, {
        $set: { active: event.type === "license.granted", source: "stellar", purchaseId: event.purchaseId, chainLedger: event.ledger, updatedAt: now },
        $setOnInsert: { materialId: event.materialId, buyerAddress, createdAt: now },
      }, { upsert: true });
    }
  }
  if (event.transactionHash) {
    const transactionKey = event.type === "purchase.completed"
      ? `${event.transactionHash}:purchase:${event.purchaseId || event.materialId}` : `${event.transactionHash}:${id}`;
    await db.collection("transactions").updateOne({ _id: transactionKey }, {
      $set: { transactionHash: event.transactionHash, type: event.type, materialId: event.materialId, buyerAddress: event.buyerAddress || null, ledger: event.ledger, updatedAt: now },
      $setOnInsert: { createdAt: now },
    }, { upsert: true });
  }
  await db.collection(COLLECTIONS.syncEvents).updateOne({ _id: id }, { $set: { appliedAt: now } });
  return { eventId: id, skipped: !!alreadyIndexed };
}

async function updateCreatorBalance(db, event, now) {
  const purchase = await db.collection(COLLECTIONS.purchases).findOne({ materialId: event.materialId, buyerAddress: String(event.buyerAddress || "").toLowerCase() });
  const sellerAddress = event.sellerAddress || purchase?.sellerAddress;
  const asset = event.asset || purchase?.asset;
  if (!sellerAddress || !asset) return;
  const [summary] = await db.collection(COLLECTIONS.purchases).aggregate([
    { $match: { sellerAddress, asset, status: "settled" } },
    { $group: { _id: null, amount: { $sum: { $convert: { input: { $ifNull: ["$sellerNetAmount", "$amount"] }, to: "decimal", onNull: 0 } } }, sales: { $sum: 1 } } },
  ]).toArray();
  await db.collection("creator_balances").updateOne({ _id: `${sellerAddress}:${asset}` }, {
    $set: { sellerAddress, asset, amount: String(summary?.amount || "0"), sales: summary?.sales || 0, updatedAt: now },
  }, { upsert: true });
}

async function defaultEnqueue(entry) {
  const { enqueueSideEffect } = await import("../backend/outbox.js");
  return enqueueSideEffect(entry);
}

/**
 * Invalidates creator analytics after a purchase or refund is indexed. Cache
 * failures are swallowed so a Redis outage can never block event processing.
 */
async function invalidateAnalyticsForEvent(db, event) {
  try {
    const {
      invalidateCreatorAnalytics,
      invalidateCreatorAnalyticsForMaterial,
    } = await import('../cache/creatorAnalytics.js');
    if (event.sellerAddress) {
      await invalidateCreatorAnalytics(event.sellerAddress);
    } else {
      await invalidateCreatorAnalyticsForMaterial(db, event.materialId);
    }
  } catch {
    // Analytics are derived data; a failed invalidation is corrected by the TTL.
  }
}

async function applyRefundEvent(db, event, refundEventId, { now, enqueue }) {
  const buyerAddress = String(event.buyerAddress || "").toLowerCase();
  if (!event.materialId || !buyerAddress) {
    throw new Error("purchase.refunded event is missing materialId or buyerAddress");
  }

  const { alreadyApplied } = await revokeEntitlementForRefund(db, {
    materialId: event.materialId,
    buyerAddress,
    refundEventId,
    purchaseId: event.purchaseId ?? null,
    transactionHash: event.transactionHash || event.txHash || null,
    chainLedger: event.ledger || null,
    now,
  });

  const purchases = db.collection(COLLECTIONS.purchases);
  const purchase = await purchases.findOne({ materialId: event.materialId, buyerAddress });
  if (purchase && purchase.refundEventId !== refundEventId) {
    await purchases.updateOne(
      { materialId: event.materialId, buyerAddress },
      {
        $set: {
          status: "refunded",
          settlementState: "Refunded",
          refundEventId,
          refundedChainPurchaseId: event.purchaseId ?? null,
          refundAmount: event.refundAmount ?? null,
          refundTxHash: event.transactionHash || event.txHash || null,
          refundedAt: now,
          updatedAt: now,
        },
      }
    );
  }

  // Analytics must be invalidated on replay too, since the purchase state may
  // still have changed on a retry after a partial failure.
  await invalidateAnalyticsForEvent(db, event);
  await updateCreatorBalance(db, event, now);

  // Only notify the buyer the first time this refund is applied, so replaying
  // a ledger range never sends duplicate emails.
  if (alreadyApplied && purchase?.refundNotificationQueued) return;

  await enqueue({
    db, dedupeKey: `refund:${refundEventId}`,
    sourceAggregate: "purchase",
    sourceId: purchase ? String(purchase._id) : `${event.materialId}:${buyerAddress}`,
    intent: {
      type: "email",
      channel: "purchase_refund",
      payload: {
        source: "indexer",
        refundEventId,
        purchaseId: purchase?._id ?? null,
        chainPurchaseId: event.purchaseId ?? null,
        materialId: event.materialId,
        buyerAddress,
        refundAmount: event.refundAmount ?? null,
        asset: event.asset ?? null,
      },
    },
  });
  if (purchase) await purchases.updateOne({ _id: purchase._id }, { $set: { refundNotificationQueued: true } });
}

function normalizeEvent(event) {
  return event.type && ["material.registered", "purchase.completed", "purchase.refunded", "license.granted", "license.revoked"].includes(event.type)
    ? event : parseContractEvent(event);
}

async function recordFailure(db, raw, source, error) {
  const id = eventId(raw);
  if (!id) throw new Error("Cannot checkpoint an event without a stable ID");
  const col = db.collection(COLLECTIONS.deadLetterEvents);
  const previous = await col.findOne({ _id: id });
  const retryCount = (previous?.retryCount || 0) + 1;
  const maxRetries = Number(process.env.INDEXER_MAX_RETRIES || 3);
  await col.updateOne({ _id: id }, {
    $set: { raw, source, lastError: String(error.message || error), retryCount, status: retryCount > maxRetries ? "failed" : "retryable", lastAttemptedAt: new Date(), nextAttemptAt: new Date(Date.now() + Math.min(60000, 1000 * 2 ** retryCount)) },
    $setOnInsert: { createdAt: new Date() },
  }, { upsert: true });
}

export async function runIndexerBatch({ db, eventSource, source = "stellar", limit = 100, enqueue }) {
  const stateId = `${source}:events`;
  const state = await db.collection(COLLECTIONS.syncState).findOne({ _id: stateId });
  const batch = await eventSource.getEvents({ cursor: state?.cursor || null, startLedger: state?.lastLedger || undefined, limit });
  let applied = 0;
  let skipped = 0;
  for (const raw of batch.events || []) {
    const event = normalizeEvent(raw);
    if (!event) { skipped++; continue; }
    try {
      const result = await applyIndexedEvent(db, { ...event, source }, enqueue ? { enqueue } : undefined);
      if (result.skipped) skipped++; else applied++;
      // A successful replay also resolves a dead letter from a partial write.
      await db.collection(COLLECTIONS.deadLetterEvents).deleteOne({ _id: result.eventId });
    } catch (error) { await recordFailure(db, raw, source, error); }
  }
  // Persist only after every event is applied or durably queued for retry.
  await db.collection(COLLECTIONS.syncState).updateOne({ _id: stateId }, {
    $set: { source, cursor: batch.nextCursor || state?.cursor || null, lastLedger: batch.lastLedger || state?.lastLedger || null, updatedAt: new Date() },
    $setOnInsert: { createdAt: new Date() },
  }, { upsert: true });
  return { applied, skipped, nextCursor: batch.nextCursor || null };
}

export function createJsonRpcEventSource({ rpcUrl, contractId, fetchImpl = fetch, startLedger = Number(process.env.INDEXER_START_LEDGER) || undefined }) {
  const contractIds = (Array.isArray(contractId) ? contractId : [contractId]).filter(Boolean);
  if (!contractIds.length) throw new Error("At least one indexer contract ID is required");
  const topicNames = [["purchase", "completed"], ["purchase", "refunded"], ["material", "registered"], ["material", "purchased"], ["license", "granted"], ["seat", "assigned"], ["entitlement", "revoked"], ["MaterialRegistered"], ["MaterialPurchased"], ["LicenseGranted"]];
  const topics = topicNames.map((names) => [...names.map((name) => nativeToScVal(name, { type: "symbol" }).toXDR("base64")), "**"]);
  async function rpc(method, params) {
    const response = await fetchImpl(rpcUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(10000) });
    if (response.ok === false) throw new Error(`Stellar RPC HTTP ${response.status}`);
    const payload = await response.json();
    if (payload.error || !payload.result) throw new Error(payload.error?.message || "Invalid Stellar RPC response");
    return payload.result;
  }
  return {
    async getEvents({ cursor, limit = 100, startLedger: savedLedger }) {
      const params = { filters: [topics.slice(0, 5), topics.slice(5)].map((group) => ({ type: "contract", contractIds, topics: group })), pagination: { limit } };
      if (cursor) params.pagination.cursor = cursor;
      else params.startLedger = savedLedger || startLedger || (await rpc("getLatestLedger", {})).sequence;
      const result = await rpc("getEvents", params);
      return { events: result.events || [], nextCursor: result.cursor || null, lastLedger: result.latestLedger || null };
    },
  };
}

export async function reprocessDeadLetters(db, { statuses = ["retryable"], limit = 100, enqueue, now = new Date() } = {}) {
  const col = db.collection(COLLECTIONS.deadLetterEvents);
  const items = typeof col.find === "function"
    ? await col.find({ status: { $in: statuses }, $or: [{ nextAttemptAt: { $lte: now } }, { nextAttemptAt: { $exists: false } }] }).limit(limit).toArray()
    : Array.from(col.records?.values() || []).filter((item) => statuses.includes(item.status) && (!item.nextAttemptAt || item.nextAttemptAt <= now));
  const reprocessed = [];
  for (const entry of items.slice(0, limit)) {
    try {
      const event = normalizeEvent(entry.raw);
      if (!event) throw new Error("Unrecognized dead-letter event");
      await applyIndexedEvent(db, event, enqueue ? { enqueue } : undefined);
      await col.deleteOne({ _id: entry._id });
      reprocessed.push({ id: entry._id });
    } catch (error) { await recordFailure(db, entry.raw, entry.source || "stellar", error); }
  }
  return { reprocessed };
}
