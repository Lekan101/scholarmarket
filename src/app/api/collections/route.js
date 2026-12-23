import { ObjectId } from "mongodb";
import { NextResponse } from "next/server";
import { withApiHardening } from "@/lib/api/hardening";
import { getDb } from "@/lib/mongodb";
import { collectionMaterials, withCollectionMaterials } from "@/lib/backend/collections";
import { getUserFromCookie } from "@/lib/api/auth";

export const runtime = "nodejs";

export async function POST(request) {
  return withApiHardening(
    request,
    { route: "collections", rateLimit: { limit: 40, windowMs: 60_000 } },
    async () => {
      try {
        const user = await getUserFromCookie(request);
        if (!user?.sub) {
          return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
        }

        let payload;
        try {
          payload = await request.json();
        } catch {
          return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
        }
        const title =
          typeof payload?.title === "string"
            ? payload.title.replace(/[\u0000-\u001F\u007F]/g, "").trim().slice(0, 120)
            : "";
        const description =
          typeof payload?.description === "string"
            ? payload.description.replace(/[\u0000-\u001F\u007F]/g, "").trim().slice(0, 2000)
            : "";
        if (!title) return NextResponse.json({ error: "Title is required" }, { status: 400 });
        if (payload.visibility !== undefined && !["public", "private"].includes(payload.visibility)) return NextResponse.json({ error: "Invalid visibility" }, { status: 400 });
        if (!Array.isArray(payload.materialIds)) return NextResponse.json({ error: "materialIds must be an array" }, { status: 400 });
        const shareSlug = typeof payload.shareSlug === "string" ? payload.shareSlug.trim().toLowerCase() : "";
        if (payload.shareSlug !== undefined && (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(shareSlug) || shareSlug.length < 3 || shareSlug.length > 80 || ObjectId.isValid(shareSlug))) return NextResponse.json({ error: "Invalid custom URL name" }, { status: 400 });
        const db = await getDb();

        const doc = {
          title,
          description,
          creatorId: user.sub,
          materialIds: [...new Set(payload.materialIds.slice(0, 500).filter((id) => typeof id === "string" && id.length > 0 && id.length <= 100))],
          visibility: payload.visibility || "private",
          ...(shareSlug ? { shareSlug } : {}),
          createdAt: new Date(),
          updatedAt: new Date(),
        };

        const result = await db.collection("collections").insertOne(doc);
        const collection = { ...doc, _id: result.insertedId };
        const materials = await collectionMaterials(db, [collection]);
        return NextResponse.json(withCollectionMaterials(collection, materials), { status: 201 });
      } catch (err) {
        if (err.code === 11000) return NextResponse.json({ error: "That custom URL name is already taken" }, { status: 409 });
        return NextResponse.json({ error: "Server error" }, { status: 500 });
      }
    }
  );
}

export async function GET(request) {
  return withApiHardening(
    request,
    { route: "collections", rateLimit: { limit: 80, windowMs: 60_000 } },
    async () => {
      try {
        const user = await getUserFromCookie(request);
        if (!user?.sub) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

        const db = await getDb();
        const items = await db
          .collection("collections")
          .find({ creatorId: user.sub })
          .sort({ createdAt: -1 })
          .toArray();

        const materials = await collectionMaterials(db, items);
        return NextResponse.json(items.map((item) => withCollectionMaterials(item, materials)), { headers: { "Cache-Control": "private, no-store" } });
      } catch (err) {
        return NextResponse.json({ error: "Server error" }, { status: 500 });
      }
    }
  );
}
