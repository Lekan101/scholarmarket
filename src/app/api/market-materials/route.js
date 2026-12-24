import { publicMaterial } from "@/lib/materials/publicMaterial";
// Resolves: Implement the endpoint to retrieve and paginate the list of available educational materials.
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { auditLog } from "@/lib/api/audit";
import { withApiHardening } from "@/lib/api/hardening";
import { parsePagination } from "@/lib/api/validation";
import { searchMaterials } from "@/lib/backend/materialSearch";
import { getDb } from "@/lib/mongodb";
import { ObjectId } from "mongodb";
import { cacheGet, cacheSet } from "@/lib/cache/redis";
import { withRevisionHistory } from "@/lib/materials/revisions";
import { withReadCache } from "@/lib/api/readCache";

export const runtime = "nodejs";

function sanitizeMaterial(doc) {
  if (!doc) return doc;
  const safe = publicMaterial(withRevisionHistory(doc));
  const averageScore = Number(safe.averageScore ?? safe.rating ?? 0) || 0;
  const feedbackCount = Number(safe.feedbackCount ?? safe.reviewsCount ?? 0) || 0;

  return publicMaterial(withRevisionHistory({
    ...safe,
    averageScore,
    rating: averageScore,
    feedbackCount,
    reviewsCount: feedbackCount,
    userAddress: safe.userAddress ?? safe.ownerAddress ?? null,
  }));
}

// GET /api/market-materials
// Returns all public materials across users, newest first
export async function GET(request) {
  return withApiHardening(
    request,
    { route: "market-materials", rateLimit: { limit: 120, windowMs: 60_000 } },
    async (requestLogger) => {
  try {
    const db = await getDb();

    const url = new URL(request.url);
    const id = url.searchParams.get("id");

    // 1️⃣ Handle single material fetch
    if (id) {
      if (!ObjectId.isValid(id)) {
        return NextResponse.json({ error: "Invalid material ID" }, { status: 400 });
      }
      
      const item = await db.collection("materials").findOne({ 
        _id: new ObjectId(id),
        status: "published",
        deletedAt: null,
        visibility: "public",
      });

      if (!item) {
        return NextResponse.json({ error: "Material not found" }, { status: 404 });
      }

      return withReadCache(request, sanitizeMaterial(item), {
        scope: "public",
        endpoint: "market-materials",
      });
    }

    // 2️⃣ Handle list fetch
    const { page, pageSize } = parsePagination(url.searchParams);

    const cacheKey = `market-materials:private-v1:${url.searchParams.toString()}`;
    const cached = await cacheGet(cacheKey);
    if (cached) {
      return withReadCache(request, publicMaterial(cached), {
        scope: "public",
        endpoint: "market-materials",
      });
    }

    const { items, total, facets } = await searchMaterials(db, url.searchParams, {
      page,
      pageSize,
      logger: requestLogger,
    });

    const normalized = items.map(sanitizeMaterial);

    const totalPages = Math.max(1, Math.ceil(total / pageSize));

    const payload = { items: normalized, page, pageSize, total, totalPages, facets };
    await cacheSet(cacheKey, payload, 600);

    return withReadCache(request, payload, {
      scope: "public",
      endpoint: "market-materials",
    });
  } catch (err) {
    if (err.name === "ValidationError") throw err;
    auditLog({ event: "market_materials_failed", route: "market-materials", method: "GET", status: 500, reason: err.message });
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
    }
  );
}
