import jwt from "jsonwebtoken";
import { createHmac } from "node:crypto";

export const DOWNLOAD_TTL_SECONDS = 300;
function signingKey() {
  const key = process.env.DOWNLOAD_SIGNING_SECRET || process.env.JWT_SECRET;
  if (!key || key.length < 32) throw new Error("Download signing key must have at least 32 characters");
  return key;
}
export function issueDownloadToken({ materialId, userId, walletAddress, revision }) {
  return jwt.sign({ materialId, walletAddress, revision: revision || "latest" }, signingKey(), {
    algorithm: "HS256", subject: userId, audience: "material-download", issuer: "scholarmarket", expiresIn: DOWNLOAD_TTL_SECONDS,
  });
}
export function readDownloadToken(token, { materialId, userId, walletAddress }) {
  const payload = jwt.verify(token, signingKey(), { algorithms: ["HS256"], audience: "material-download", issuer: "scholarmarket", subject: userId });
  if (payload.materialId !== materialId || payload.walletAddress !== walletAddress) throw new Error("Download token does not match this session");
  return payload;
}
export function downloadIpHash(request) {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
  return createHmac("sha256", signingKey()).update(ip).digest("hex");
}
