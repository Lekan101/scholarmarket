import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { getDb } from "@/lib/mongodb";
import { getUserFromCookie } from "@/lib/api/auth";
import { auditLog } from "@/lib/api/audit";
import { withApiHardening } from "@/lib/api/hardening";
import { verifyEntitlement } from "@/lib/entitlement";
import { normalizeBuyerAddress } from "@/lib/purchases/access";
import { resolveRevisionCid, normalizeRevisionHistory, currentFileOf } from "@/lib/materials/revisions";
import { issueDownloadToken, readDownloadToken, downloadIpHash, DOWNLOAD_TTL_SECONDS } from "./tokens";
import { MAX_FILE_SIZE_BYTES } from "@/lib/materials/uploadLimits";
import { privateFileUrl } from "./privateStorage";

const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" };
export async function handleDownload(request, id, { stream = false } = {}) {
  return withApiHardening(request, { route: "material-download", rateLimit: { limit: 60, windowMs: 60000 } }, async () => {
    let user;
    let ipHash;
    function audit(status, reason) { auditLog({ event: "download_attempt", route: "material-download", method: "GET", status, reason, actor: user?.sub, materialId: id, ipHash }); }
    function fail(status, error) { audit(status, error); return NextResponse.json({ error }, { status, headers }); }
    try {
      if (typeof id !== "string" || !id.length || id.length > 100) return fail(400, "Invalid material ID");
      ipHash = downloadIpHash(request);
      user = await getUserFromCookie(request);
      if (!user?.sub) return fail(401, "Authentication required");
      const walletAddress = normalizeBuyerAddress(user.walletAddress || user.address || user.id);
      if (!walletAddress) return fail(403, "A verified wallet is required");
      const url = new URL(request.url);
      const claimedBuyer = url.searchParams.get("buyerAddress");
      if (claimedBuyer && normalizeBuyerAddress(claimedBuyer) !== walletAddress) return fail(403, "Cannot request downloads for another account");
      const token = url.searchParams.get("token");
      let revision = url.searchParams.get("revision") || "latest";
      if (token) {
        try { revision = readDownloadToken(token, { materialId: id, userId: user.sub, walletAddress }).revision; }
        catch { return fail(403, "Download link is expired or does not belong to this session"); }
      }
      const db = await getDb();
      const material = await db.collection("materials").findOne(ObjectId.isValid(id) ? { _id: new ObjectId(id) } : { materialId: id });
      if (!material || material.deletedAt) return fail(404, "Material not found");
      const resolved = resolveRevisionCid(material, revision);
      if (!resolved?.cid) return fail(404, "Material file or revision not found");
      const creator = normalizeBuyerAddress(material.userAddress || material.ownerAddress);
      const storedFile = await db.collection("private_files").findOne({ _id: `${resolved.cid}:${creator}` });
      if (!storedFile || storedFile.storageNetwork !== "private") return fail(503, "This file must be migrated to private storage before downloading");
      if (!creator || storedFile.uploaderAddress !== creator) return fail(403, "File ownership could not be verified");
      const quarantine = await db.collection("quarantine").findOne({ contentHash: resolved.cid });
      if (quarantine && quarantine.state !== "clean") return fail(403, "This file is awaiting a safety review");
      const isOwner = [material.userAddress, material.ownerAddress].some((address) => address && normalizeBuyerAddress(address) === walletAddress);
      const free = material.visibility === "public" && Number(material.price) === 0;
      let accessSource = isOwner ? "owner" : free ? "free-public" : "entitlement";
      if (!isOwner && !free) {
        let entitlement = await verifyEntitlement(id, walletAddress);
        if (!entitlement.hasAccess && material.materialId && material.materialId !== id) entitlement = await verifyEntitlement(material.materialId, walletAddress);
        if (!entitlement.hasAccess) return fail(403, "You do not hold an active entitlement. Please purchase this material first.");
        accessSource = entitlement.source;
      }
      if (!token && !stream) {
        const signed = issueDownloadToken({ materialId: id, userId: user.sub, walletAddress, revision });
        const downloadUrl = `/api/download/${encodeURIComponent(id)}?token=${encodeURIComponent(signed)}`;
        const safeRevision = ({ cid: _cid, storageKey: _key, fileUrl: _url, ...safe }) => safe;
        audit(200, "link-issued");
        return NextResponse.json({ success: true, ok: true, materialId: id, downloadUrl, fileUrl: downloadUrl, title: material.title, fileName: resolved.revision?.fileName || material.fileName || material.title || id,
          contentType: resolved.revision?.contentType || material.contentType || "application/octet-stream", expiresIn: DOWNLOAD_TTL_SECONDS, source: accessSource,
          revision: resolved.revision ? safeRevision(resolved.revision) : null, revisions: normalizeRevisionHistory(material).map(safeRevision),
        }, { headers });
      }
      const upstream = await fetch(await privateFileUrl(resolved.cid), { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(30000) });
      if (!upstream.ok || !upstream.body) return fail(503, "Private file storage is unavailable");
      let body = upstream.body;
      const checksum = storedFile.sha256Hash || (resolved.cid === currentFileOf(material).cid ? material.sha256Hash || (/^[a-f0-9]{64}$/i.test(material.contentHash || "") ? material.contentHash : null) : null);
      if (checksum) {
        if (!/^[a-f0-9]{64}$/i.test(checksum)) return fail(503, "File checksum metadata is invalid");
        const reader = upstream.body.getReader();
        const chunks = [];
        const hash = createHash("sha256");
        let length = 0;
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          length += value.byteLength;
          if (length > MAX_FILE_SIZE_BYTES) { await reader.cancel(); return fail(413, "File exceeds the allowed download size"); }
          chunks.push(Buffer.from(value));
          hash.update(value);
        }
        if (hash.digest("hex") !== checksum.toLowerCase()) return fail(422, "File integrity verification failed");
        body = Buffer.concat(chunks, length);
      }
      const fileName = String(resolved.revision?.fileName || material.fileName || material.title || "material").replace(/[\r\n\\/]/g, "_");
      audit(200, "stream-granted");
      return new Response(body, { headers: { ...headers, "Content-Type": "application/octet-stream", "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}` } });
    } catch { return fail(503, "Download service is temporarily unavailable"); }
  });
}
