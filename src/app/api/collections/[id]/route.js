import { NextResponse } from "next/server";
import { withApiHardening } from "@/lib/api/hardening";
import { getDb } from "@/lib/mongodb";
import { ObjectId } from "mongodb";
import { getUserFromCookie } from "@/lib/api/auth";
import { collectionMaterials, withCollectionMaterials } from "@/lib/backend/collections";

export const runtime = "nodejs";

export async function GET(request, { params }) {
  return withApiHardening(request, { route: "collection_detail", rateLimit: { limit: 80, windowMs: 60_000 } }, async () => {
    try {
      const { id } = await params;
      if (!ObjectId.isValid(id) && !/^[a-z][a-z0-9-]{2,79}$/.test(id)) return NextResponse.json({ error: "Invalid collection ID" }, { status: 400 });
      const user = await getUserFromCookie(request);
      const db = await getDb();
      const collection = await db.collection("collections").findOne(ObjectId.isValid(id) ? { _id: new ObjectId(id) } : { shareSlug: id });
      const isOwner = !!user?.sub && collection?.creatorId === user.sub;
      if (!collection || (!isOwner && collection.visibility !== "public")) {
        return NextResponse.json({ error: "Collection not found" }, { status: 404 });
      }
      const materials = await collectionMaterials(db, [collection]);
      return NextResponse.json(withCollectionMaterials(collection, materials, isOwner), { headers: { "Cache-Control": "private, no-store" } });
    } catch {
      return NextResponse.json({ error: "Server error" }, { status: 500 });
    }
  });
}

// Membership operations are atomic, so edits from different tabs cannot overwrite each other.
export async function PATCH(request, { params }) {
  return withApiHardening(request, { route: "collection_update", rateLimit: { limit: 80, windowMs: 60_000 } }, async () => {
    try {
      const user = await getUserFromCookie(request);
      if (!user?.sub) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      const { id } = await params;
      if (!ObjectId.isValid(id)) return NextResponse.json({ error: "Invalid collection ID" }, { status: 400 });
      let payload;
      try { payload = await request.json(); } catch {
        return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
      }
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) return NextResponse.json({ error: "Invalid update" }, { status: 400 });
      const update = { $set: { updatedAt: new Date() } };
      if (payload.visibility !== undefined) {
        if (!["private", "public"].includes(payload.visibility)) return NextResponse.json({ error: "Invalid visibility" }, { status: 400 });
        update.$set.visibility = payload.visibility;
      }
      if (payload.materialId !== undefined) {
        if (typeof payload.materialId !== "string" || !payload.materialId.length || payload.materialId.length > 100 || !["add", "remove"].includes(payload.action)) {
          return NextResponse.json({ error: "Invalid membership update" }, { status: 400 });
        }
        update[payload.action === "add" ? "$addToSet" : "$pull"] = { materialIds: payload.materialId };
      }
      if (payload.visibility === undefined && payload.materialId === undefined) return NextResponse.json({ error: "No changes supplied" }, { status: 400 });
      const db = await getDb();
      const collection = await db.collection("collections").findOneAndUpdate(
        { _id: new ObjectId(id), creatorId: user.sub }, update, { returnDocument: "after" }
      );
      if (!collection) return NextResponse.json({ error: "Collection not found" }, { status: 404 });
      const materials = await collectionMaterials(db, [collection]);
      return NextResponse.json(withCollectionMaterials(collection, materials));
    } catch {
      return NextResponse.json({ error: "Server error" }, { status: 500 });
    }
  });
}
