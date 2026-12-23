import { logger } from "../logger.js";
const SAFE_FIELDS = new Set([
  "event",
  "ipHash",
  "route",
  "method",
  "status",
  "reason",
  "actor",
  "walletAddress",
  "materialId",
  "cursor",
  "eventId",
  "target",
  "payloadDiff",
]);

export function auditLog(fields) {
  const entry = { timestamp: new Date().toISOString() };

  for (const [key, value] of Object.entries(fields || {})) {
    if (SAFE_FIELDS.has(key) && value !== undefined && value !== null) {
      entry[key] = key === "payloadDiff" ? JSON.stringify(value).slice(0, 2000) : String(value).slice(0, 300);
    }
  }

  logger.info(entry);

  void import("../mongodb.js")
    .then(async ({ getDb }) => {
      const db = await getDb();
      await db.collection("audit_logs").insertOne({
        ...entry,
        action: entry.event || entry.action || "unknown",
        target: entry.target || entry.materialId || entry.walletAddress || null,
        createdAt: new Date(entry.timestamp),
      });
    })
    .catch(() => {});
}
