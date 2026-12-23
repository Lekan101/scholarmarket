import { NextResponse } from "next/server";
import { getDb } from "@/lib/db/mongodb";
import { getUserFromCookie } from "@/lib/api/auth";
import { getSafeClientErrorMessage, HttpError, ValidationError } from "@/lib/api/validation";
import { createBundle, listCreatorBundles } from "@/lib/bundles/bundleService";
import { logger } from "@/lib/logger";

export async function GET(request) {
  try {
    const user = await getUserFromCookie(request);
    const creatorAddress = user?.walletAddress || user?.address;
    if (!creatorAddress) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const db = await getDb();
    const bundles = await listCreatorBundles(db, creatorAddress);
    return NextResponse.json({ bundles });
  } catch (error) {
    logger.error("GET /api/creator/bundles error:", error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    const user = await getUserFromCookie(request);
    const creatorAddress = user?.walletAddress || user?.address;
    if (!creatorAddress) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const body = await request.json();
    const db = await getDb();
    const bundle = await createBundle(db, {
      creatorAddress,
      title: body.title,
      materialIds: body.materialIds,
      price: body.price,
      asset: body.asset,
    });
    return NextResponse.json({ bundle }, { status: 201 });
  } catch (error) {
    if (error instanceof ValidationError || error instanceof HttpError) {
      return NextResponse.json({ error: error.message }, { status: error.status || 400 });
    }
    logger.error("POST /api/creator/bundles error:", error);
    return NextResponse.json(
      { error: getSafeClientErrorMessage(error, "Server error") },
      { status: 500 },
    );
  }
}
