import { getDb } from "@/lib/mongodb";

const CACHE_TTL_MS = 30_000;
const cache = new Map();

function envName(key) {
  return `FEATURE_${key.replace(/[^a-z0-9]/gi, "_").toUpperCase()}`;
}

function normalizeWallet(walletAddress) {
  return typeof walletAddress === "string" ? walletAddress.trim().toLowerCase() : "";
}

export function rolloutBucket(walletAddress, key) {
  let hash = 2166136261;
  for (const char of `${key}:${normalizeWallet(walletAddress)}`) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % 100;
}

export function enabledFor(flag, walletAddress) {
  if (!flag?.enabled) return false;

  const normalizedWallet = normalizeWallet(walletAddress);
  if (
    normalizedWallet &&
    Array.isArray(flag.allowlist) &&
    flag.allowlist.some((entry) => normalizeWallet(entry) === normalizedWallet)
  ) {
    return true;
  }

  const rolloutPercent =
    flag.rolloutPercent === undefined || flag.rolloutPercent === null
      ? 100
      : Number(flag.rolloutPercent);

  if (!Number.isFinite(rolloutPercent) || rolloutPercent <= 0) return false;
  if (rolloutPercent >= 100) return true;
  if (!normalizedWallet) return false;

  return rolloutBucket(normalizedWallet, flag.key) < rolloutPercent;
}

export async function getFlag(key, { walletAddress } = {}) {
  const override = process.env[envName(key)];
  if (override !== undefined) return override === "true";
  const cached = cache.get(key);
  if (!cached || cached.expiresAt <= Date.now()) {
    const db = await getDb();
    const flag = await db.collection("feature_flags").findOne({ key });
    cache.set(key, { flag, expiresAt: Date.now() + CACHE_TTL_MS });
    return Boolean(flag && enabledFor(flag, walletAddress));
  }
  return Boolean(cached.flag && enabledFor(cached.flag, walletAddress));
}

export async function listPublicFlags() {
  const db = await getDb();
  return db
    .collection("feature_flags")
    .find({ public: true })
    .project({ _id: 0, key: 1, enabled: 1, rolloutPercent: 1 })
    .toArray();
}

export function clearFlagCache() {
  cache.clear();
}
