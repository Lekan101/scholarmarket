import { setTimeout as delay } from "node:timers/promises";
import { runIndexerBatch, reprocessDeadLetters } from "../lib/indexer/stellarIndexer.js";

export { createJsonRpcEventSource, runIndexerBatch } from "../lib/indexer/stellarIndexer.js";

/** Drain full pages immediately, then poll at two seconds while caught up. */
export async function runStellarIndexer({ db, eventSource, signal, pollIntervalMs = 2000, limit = 100, onBatch = () => {}, onError = () => {}, sleep = delay }) {
  while (!signal?.aborted) {
    try {
      const result = await runIndexerBatch({ db, eventSource, limit });
      await reprocessDeadLetters(db, { limit });
      onBatch(result);
      if (result.applied + result.skipped >= limit) continue;
    } catch (error) { onError(error); }
    try { await sleep(pollIntervalMs, undefined, { signal }); }
    catch (error) { if (error.name !== "AbortError") throw error; }
  }
}
