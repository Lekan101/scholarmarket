import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const { mockGetDb } = vi.hoisted(() => ({
  mockGetDb: vi.fn(),
}));

vi.mock("@/lib/mongodb", () => ({
  getDb: mockGetDb,
}));

import {
  clearFlagCache,
  enabledFor,
  getFlag,
  listPublicFlags,
  rolloutBucket,
} from "@/lib/features/flags";

describe("feature flags evaluation", () => {
  beforeEach(() => {
    clearFlagCache();
    vi.clearAllMocks();
  });

  afterEach(() => {
    clearFlagCache();
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("treats { enabled: true } without rolloutPercent as on for everyone including anonymous visitors", () => {
    const flag = { key: "new_checkout", enabled: true };

    expect(enabledFor(flag, undefined)).toBe(true);
    expect(enabledFor(flag, "")).toBe(true);
    expect(enabledFor(flag, "GABC123456")).toBe(true);
  });

  it("returns false when flag.enabled is false even with rolloutPercent 100 or allowlist match", () => {
    const flag = {
      key: "disabled_feature",
      enabled: false,
      rolloutPercent: 100,
      allowlist: ["GABC123456"],
    };

    expect(enabledFor(flag, undefined)).toBe(false);
    expect(enabledFor(flag, "GABC123456")).toBe(false);
  });

  it("matches allowlist entries case-insensitively even when rolloutPercent is 0", () => {
    const flag = {
      key: "beta_search",
      enabled: true,
      rolloutPercent: 0,
      allowlist: ["GABC123XYZ", "  0xDeAdBeEf  "],
    };

    expect(enabledFor(flag, "gabc123xyz")).toBe(true);
    expect(enabledFor(flag, "GABC123XYZ")).toBe(true);
    expect(enabledFor(flag, "0xdeadbeef")).toBe(true);
    expect(enabledFor(flag, "GOTHER999")).toBe(false);
    expect(enabledFor(flag, undefined)).toBe(false);
  });

  it("enables 100% rollout for anonymous visitors and gates partial rollouts by deterministic bucket", () => {
    const fullRollout = { key: "full", enabled: true, rolloutPercent: 100 };
    expect(enabledFor(fullRollout, undefined)).toBe(true);

    const partial = { key: "partial_feature", enabled: true, rolloutPercent: 50 };
    expect(enabledFor(partial, undefined)).toBe(false);

    const wallet = "GUSERWALLETADDRESS0001";
    const bucket = rolloutBucket(wallet, partial.key);
    expect(enabledFor(partial, wallet)).toBe(bucket < 50);
    // Bucket assignment is case-insensitive
    expect(enabledFor(partial, wallet.toLowerCase())).toBe(bucket < 50);
  });

  it("loads flags through getFlag and respects env overrides", async () => {
    const findOne = vi.fn().mockResolvedValue({
      key: "dark_mode",
      enabled: true,
    });
    mockGetDb.mockResolvedValue({
      collection: vi.fn(() => ({ findOne })),
    });

    expect(await getFlag("dark_mode")).toBe(true);
    expect(findOne).toHaveBeenCalledTimes(1);

    vi.stubEnv("FEATURE_DARK_MODE", "false");
    expect(await getFlag("dark_mode")).toBe(false);
  });

  it("expires the 30 second cache", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    const findOne = vi.fn()
      .mockResolvedValueOnce({ key: "cached_flag", enabled: true })
      .mockResolvedValueOnce({ key: "cached_flag", enabled: false });
    mockGetDb.mockResolvedValue({
      collection: vi.fn(() => ({ findOne })),
    });

    expect(await getFlag("cached_flag")).toBe(true);
    vi.advanceTimersByTime(30_000);
    expect(await getFlag("cached_flag")).toBe(false);
    expect(findOne).toHaveBeenCalledTimes(2);
  });

  it("rollout buckets distribute addresses across the available buckets", () => {
    const buckets = new Set();
    for (let index = 0; index < 10_000; index += 1) {
      buckets.add(rolloutBucket(`GTEST${index}`, "distribution"));
    }
    expect(buckets.size).toBeGreaterThan(90);
  });

  it("lists only public flags", async () => {
    const toArray = vi.fn().mockResolvedValue([
      { key: "public_flag", enabled: true, rolloutPercent: 100 },
    ]);
    const project = vi.fn(() => ({ toArray }));
    const find = vi.fn(() => ({ project }));
    mockGetDb.mockResolvedValue({
      collection: vi.fn(() => ({ find })),
    });

    await expect(listPublicFlags()).resolves.toEqual([
      { key: "public_flag", enabled: true, rolloutPercent: 100 },
    ]);
    expect(find).toHaveBeenCalledWith({ public: true });
  });
});
