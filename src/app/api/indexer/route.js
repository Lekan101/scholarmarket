export const dynamic = "force-dynamic";
import { logger } from "@/lib/logger";
export const maxDuration = 60;

import { NextResponse } from "next/server";
import { acquireLeaderLock } from "@/lib/cache/redis";
import { getDb } from "@/lib/mongodb";
import {
  runIndexerBatch,
  createJsonRpcEventSource,
  reprocessDeadLetters,
} from "@/lib/indexer/stellarIndexer";
import {
  PURCHASE_MANAGER_CONTRACT_ID,
  MATERIAL_REGISTRY_CONTRACT_ID,
  STELLAR_RPC_URL,
} from "@/lib/config/chain";

const INDEXER_SECRET = process.env.INDEXER_SECRET ?? "";
const BATCH_LIMIT = 100;

function isAuthorised(request) {
  if (!INDEXER_SECRET) return false;

  const authHeader = request.headers.get("authorization") ?? "";
  if (authHeader === `Bearer ${INDEXER_SECRET}`) return true;

  const legacyHeader = request.headers.get("x-indexer-secret") ?? "";
  if (legacyHeader === INDEXER_SECRET) return true;

  return false;
}

export async function POST(request) {
  if (!isAuthorised(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const contractIds = [
    PURCHASE_MANAGER_CONTRACT_ID,
    MATERIAL_REGISTRY_CONTRACT_ID,
  ].filter(Boolean);

  if (!contractIds.length) return NextResponse.json({ error: "Indexer contracts are not configured" }, { status: 503 });

  const eventSource = createJsonRpcEventSource({
    rpcUrl: STELLAR_RPC_URL,
    contractId: contractIds,
  });

  let db;
  try {
    db = await getDb();
  } catch (err) {
    logger.error("[indexer] DB connection failed:", err);
    return NextResponse.json(
      { error: "Database unavailable" },
      { status: 503 }
    );
  }

  const lock = await acquireLeaderLock("stellar-indexer:lock", { ttlMs: 60000, renewalIntervalMs: 20000 });
  if (!lock) return NextResponse.json({ error: "Indexer is already running or its lock service is unavailable" }, { status: 503 });
  try {
    const result = await runIndexerBatch({
      db,
      eventSource,
      source: "stellar",
      limit: BATCH_LIMIT,
    });

    await reprocessDeadLetters(db, { limit: BATCH_LIMIT });

    logger.info(
      `[indexer] batch complete — applied:${result.applied} skipped:${result.skipped} cursor:${result.nextCursor}`
    );

    return NextResponse.json({
      ok: true,
      applied: result.applied,
      skipped: result.skipped,
      nextCursor: result.nextCursor,
    });
  } catch (err) {
    logger.error("[indexer] batch error:", err);
    return NextResponse.json(
      { error: "Indexer batch failed", detail: err.message },
      { status: 500 }
    );
  } finally { await lock.releaseLock(); }
}

export async function GET(request) {
  if (!isAuthorised(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const db = await getDb();
    const state = await db
      .collection("sync_state")
      .findOne({ _id: "stellar:events" });

    return NextResponse.json({
      synced: !!state,
      cursor: state?.cursor ?? null,
      lastLedger: state?.lastLedger ?? null,
      updatedAt: state?.updatedAt ?? null,
    });
  } catch (err) {
    return NextResponse.json(
      { error: "Failed to read sync state" },
      { status: 500 }
    );
  }
}
