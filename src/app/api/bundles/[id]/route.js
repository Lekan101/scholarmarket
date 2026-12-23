import { publicMaterial } from "@/lib/materials/publicMaterial";
import { NextResponse } from "next/server";
import { getDb } from "@/lib/db/mongodb";
import { getUserFromCookie } from "@/lib/api/auth";
import { HttpError, ValidationError } from "@/lib/api/validation";
import { getPublicBundleById, purchaseBundle } from "@/lib/bundles/bundleService";
import { logger } from "@/lib/logger";

export async function GET(_request, { params }) {
  try {
    const { id } = await params;
    const db = await getDb();
    const bundle = await getPublicBundleById(db, id);
    return NextResponse.json({ bundle });
  } catch (error) {
    if (error instanceof ValidationError || error instanceof HttpError) {
      return NextResponse.json({ error: error.message }, { status: error.status || 400 });
    }
    logger.error("GET /api/bundles/[id] error:", error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export async function POST(request, { params }) {
  try {
    const user = await getUserFromCookie(request);
    const buyerAddress = user?.walletAddress || user?.address;
    if (!buyerAddress) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const db = await getDb();
    const receipt = await purchaseBundle(db, {
      bundleId: id,
      buyerAddress,
      txHash: body.txHash,
    });
    return NextResponse.json(receipt, { status: 201 });
  } catch (error) {
    if (error instanceof ValidationError || error instanceof HttpError) {
      return NextResponse.json({ error: error.message }, { status: error.status || 400 });
    }
    logger.error("POST /api/bundles/[id] error:", error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
import { getDb } from "@/lib/mongodb";
import { parseObjectId } from "@/lib/api/validation";

const HIDDEN_VISIBILITIES = new Set(["private", "delisted", "draft"]);

function isPublishableMaterial(material) {
  if (!material) return false;
  if (material.deletedAt != null) return false;
  if (material.published === false || material.status === "unpublished" || material.status === "draft") {
    return false;
  }
  if (material.visibility && HIDDEN_VISIBILITIES.has(String(material.visibility).toLowerCase())) {
    return false;
  }
  return true;
}

export async function GET(_request, { params }) {
  const id = (await params).id;
  const db = await getDb();
  const bundleObjectId = parseObjectId(id);
  const bundle = await db.collection("bundles").findOne({ _id: bundleObjectId ?? id });
  if (!bundle) {
    return NextResponse.json({ error: "Bundle not found" }, { status: 404 });
  }

  const materialObjectIds = (bundle.materialIds || [])
    .map((value) => parseObjectId(value))
    .filter(Boolean);

  const rawMaterials =
    materialObjectIds.length > 0
      ? await db
          .collection("materials")
          .find({
            _id: { $in: materialObjectIds },
            deletedAt: null,
            visibility: { $nin: Array.from(HIDDEN_VISIBILITIES) },
          })
          .toArray()
      : [];

  const materials = rawMaterials.filter(isPublishableMaterial).map(publicMaterial);
  const total = materials.reduce((sum, material) => sum + Number(material.price || 0), 0);
  const effectivePrice = bundle.price === undefined || bundle.price === null ? total : Number(bundle.price);
  const savings = Number.isFinite(effectivePrice) ? Math.max(0, total - effectivePrice) : 0;

  return NextResponse.json({
    ...bundle,
    id: String(bundle._id),
    materials,
    total,
    savings,
  });
}
