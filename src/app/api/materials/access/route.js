import { NextResponse } from "next/server";
import { getDb } from "@/lib/mongodb";
import { withApiHardening } from "@/lib/api/hardening";
import { accessStatus } from "@/lib/purchases/access";

export const dynamic = "force-dynamic";

/**
 * GET /api/materials/access?materialId=&buyerAddress=
 * Returns a simple access status for a material for a buyer.
 */
export async function GET(request) {
  return withApiHardening(
    request,
    { route: "materials/access", rateLimit: { limit: 60, windowMs: 60_000 } },
    async () => {
      const { searchParams } = new URL(request.url);
      const materialId = searchParams.get("materialId") || "";
      const buyerAddress = searchParams.get("buyerAddress") || "";

      if (!materialId || !buyerAddress) {
        return NextResponse.json(
          { error: "Missing materialId or buyerAddress" },
          { status: 400 }
        );
      }

      const db = await getDb();
      const result = await accessStatus(db, materialId, buyerAddress);

      if (result?.statusCode) {
        return NextResponse.json({ error: result.error }, { status: result.statusCode });
      }
      return NextResponse.json(result);
    }
  );
}

/**
 * POST /api/materials/access
 * Starts a learner access request without granting access. Payment completion
 * must be recorded separately through /api/purchase.
 */
export async function POST(request) {
  return withApiHardening(
    request,
    { route: "materials/access", rateLimit: { limit: 30, windowMs: 60_000 } },
    async () => {
      const body = await request.json();
      const materialId = body?.materialId || "";
      const buyerAddress = body?.buyerAddress || "";

      if (!materialId || !buyerAddress) {
        return NextResponse.json(
          { error: "Missing materialId or buyerAddress" },
          { status: 400 }
        );
      }

      const { createPendingAccessRequest } = await import("@/lib/purchases/access");
      const db = await getDb();
      const result = await createPendingAccessRequest(db, materialId, buyerAddress, body);

      if (result?.statusCode) {
        return NextResponse.json({ error: result.error }, { status: result.statusCode });
      }
      return NextResponse.json(result, { status: result.hasAccess ? 200 : 202 });
    }
  );
}
