import { NextResponse } from "next/server";
import { getDb } from "@/lib/db/mongodb";
import { getUserFromCookie } from "@/lib/api/auth";
import { HttpError, ValidationError } from "@/lib/api/validation";
import { deleteCreatorBundle, updateCreatorBundle } from "@/lib/bundles/bundleService";
import { logger } from "@/lib/logger";

export async function PATCH(request, { params }) {
  try {
    const user = await getUserFromCookie(request);
    const creatorAddress = user?.walletAddress || user?.address;
    if (!creatorAddress) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const { id } = await params;
    const body = await request.json();
    const db = await getDb();
    const bundle = await updateCreatorBundle(db, id, creatorAddress, body);
    return NextResponse.json({ bundle });
  } catch (error) {
    if (error instanceof ValidationError || error instanceof HttpError) {
      return NextResponse.json({ error: error.message }, { status: error.status || 400 });
    }
    logger.error("PATCH /api/creator/bundles/[id] error:", error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export async function DELETE(request, { params }) {
  try {
    const user = await getUserFromCookie(request);
    const creatorAddress = user?.walletAddress || user?.address;
    if (!creatorAddress) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const { id } = await params;
    const db = await getDb();
    const result = await deleteCreatorBundle(db, id, creatorAddress);
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof ValidationError || error instanceof HttpError) {
      return NextResponse.json({ error: error.message }, { status: error.status || 400 });
    }
    logger.error("DELETE /api/creator/bundles/[id] error:", error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
