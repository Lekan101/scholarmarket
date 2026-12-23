import { describe, it, expect, vi } from "vitest";
import { runStellarIndexer } from "../stellarIndexer";
const mocks = vi.hoisted(() => ({ batch: vi.fn(), retry: vi.fn(async () => ({})) }));
vi.mock("@/lib/indexer/stellarIndexer.js", () => ({ runIndexerBatch: mocks.batch, reprocessDeadLetters: mocks.retry }));
describe("indexer daemon", () => {
  it("drains full pages immediately and stops cleanly on shutdown", async () => {
    const controller = new AbortController();
    mocks.batch.mockResolvedValueOnce({ applied: 100, skipped: 0 }).mockResolvedValueOnce({ applied: 1, skipped: 0 });
    const sleep = vi.fn(async () => {});
    let batches = 0;
    await runStellarIndexer({ db: {}, eventSource: {}, signal: controller.signal, sleep, onBatch: () => { if (++batches === 2) controller.abort(); } });
    expect(batches).toBe(2);
    expect(mocks.retry).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(sleep.mock.calls[0][0]).toBe(2000);
  });
  it("retries polling after RPC outages without losing the worker", async () => {
    mocks.batch.mockReset().mockRejectedValueOnce(new Error("RPC offline")).mockResolvedValueOnce({ applied: 0, skipped: 0 });
    const controller = new AbortController();
    const onError = vi.fn();
    const sleep = vi.fn(async () => {});
    await runStellarIndexer({ db: {}, eventSource: {}, signal: controller.signal, sleep, onError, onBatch: () => controller.abort() });
    expect(onError).toHaveBeenCalledOnce();
    expect(mocks.batch).toHaveBeenCalledTimes(2);
  });
});
