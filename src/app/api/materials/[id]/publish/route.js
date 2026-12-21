export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { StrKey } from "@stellar/stellar-sdk";
import { getDb } from "@/lib/mongodb";
import { getUserFromCookie } from "@/lib/api/auth";
import { auditLog } from "@/lib/api/audit";
import { withApiHardening } from "@/lib/api/hardening";
import {
  validatePublishRequest,
  getPublishingChecklist,
} from "@/lib/publishing/checklist";
import { ObjectId } from "mongodb";
import { publishWithFollowers } from "@/lib/backend/creatorFollows";
import { invalidateMarketplaceCache } from "@/lib/cache/redis";
import { logger } from "@/lib/logger";

function validateContractId(rawContractId) {
  if (rawContractId === undefined || rawContractId === null) {
    return { valid: true, contractId: undefined };
  }

  if (typeof rawContractId !== "string") {
    return { valid: false, error: "Invalid Soroban contract ID" };
  }

  const contractId = rawContractId.trim();
  if (!contractId || !StrKey.isValidContract(contractId)) {
    return { valid: false, error: "Invalid Soroban contract ID" };
  }

  const configuredRegistry = (process.env.NEXT_PUBLIC_MATERIAL_REGISTRY_CONTRACT_ID || "").trim();
  if (!configuredRegistry || contractId !== configuredRegistry) {
    return {
      valid: false,
      error: "Contract ID does not match the configured material registry",
    };
  }

  return { valid: true, contractId };
}

/**
 * POST /api/materials/[id]/publish
 *
 * Publishes a material after verifying:
 *   1. The requester is authenticated.
 *   2. The requester owns the material.
 *   3. The material has all required fields populated (publishing checklist).
 *   4. Any supplied contractId is a valid Soroban contract strkey matching
 *      NEXT_PUBLIC_MATERIAL_REGISTRY_CONTRACT_ID.
 */
export async function POST(request, { params }) {
  return withApiHardening(
    request,
    { route: "material-publish", rateLimit: { limit: 20, windowMs: 60_000 } },
    async (requestLogger) => {
      try {
        const materialId = (await params)?.id;
        if (!materialId) {
          return NextResponse.json({ error: "Material not found" }, { status: 404 });
        }

        // ── Authenticate ──────────────────────────────────────────────────
        const user = await getUserFromCookie(request);
        if (!user) {
          auditLog({ event: "publish_auth_failed", route: "material-publish", method: "POST", status: 401, materialId });
          return NextResponse.json({ error: "Authentication required" }, { status: 401 });
        }

        const userAddress = user.walletAddress || user.address || user.id;
        if (!userAddress) {
          auditLog({ event: "publish_no_address", route: "material-publish", method: "POST", status: 400, actor: user.sub, materialId });
          return NextResponse.json({ error: "No wallet address on account" }, { status: 400 });
        }

        // ── Resolve material ──────────────────────────────────────────────
        const db = await getDb();
        const material = await db.collection("materials").findOne({
          _id: ObjectId.isValid(materialId) ? new ObjectId(materialId) : materialId,
          deletedAt: null,
        });
        if (!material) {
          auditLog({ event: "publish_not_found", route: "material-publish", method: "POST", status: 404, materialId });
          return NextResponse.json({ error: "Material not found" }, { status: 404 });
        }

        // ── Validate publish readiness ────────────────────────────────────
        const validation = validatePublishRequest(material, userAddress);
        if (!validation.valid) {
          auditLog({
            event: "publish_validation_failed",
            route: "material-publish",
            method: "POST",
            status: validation.status,
            actor: user.sub,
            materialId,
            reason: validation.error,
          });
          return NextResponse.json(
            {
              error: validation.error,
              checklist: validation.checklist,
            },
            { status: validation.status }
          );
        }

        // ── Parse and validate request body ───────────────────────────────
        let body = {};
        try {
          body = await request.json();
        } catch (err) {
          if (err?.status === 413) throw err;
          body = {};
        }

        const contractValidation = validateContractId(body?.contractId);
        if (!contractValidation.valid) {
          auditLog({
            event: "publish_invalid_contract_id",
            route: "material-publish",
            method: "POST",
            status: 400,
            actor: user.sub,
            materialId,
            reason: contractValidation.error,
          });
          return NextResponse.json(
            { error: contractValidation.error },
            { status: 400 }
          );
        }

        if (validation.alreadyPublished) {
          auditLog({
            event: "publish_already_published",
            route: "material-publish",
            method: "POST",
            status: 200,
            actor: user.sub,
            materialId,
          });
          return NextResponse.json(
            {
              success: true,
              status: "published",
              alreadyPublished: true,
              checklist: validation.checklist,
            },
            { status: 200 }
          );
        }

        // ── Persist published status ──────────────────────────────────────
        const updatePayload = {
          status: "published",
          publishedAt: new Date(),
          updatedAt: new Date(),
          creatorAddressLower: String(material.userAddress || material.ownerAddress || "").toLowerCase(),
        };

        if (contractValidation.contractId) {
          updatePayload.contractId = contractValidation.contractId;
        }

        const published = await publishWithFollowers(db, material, updatePayload);
        if (!published) {
          return NextResponse.json({ error: "Material changed; reload before publishing" }, { status: 409 });
        }
        await invalidateMarketplaceCache();

        auditLog({
          event: "publish_success",
          route: "material-publish",
          method: "POST",
          status: 200,
          actor: user.sub,
          materialId,
        });

        return NextResponse.json(
          {
            success: true,
            status: "published",
            checklist: validation.checklist,
          },
          { status: 200 }
        );
      } catch (err) {
        if (err?.status === 413) throw err;
        (requestLogger || logger).error({ err }, "Publish error");
        return NextResponse.json({ error: "Server error" }, { status: 500 });
      }
    }
  );
}

/**
 * GET /api/materials/[id]/publish
 *
 * Returns the publishing checklist for a material without publishing it.
 * Useful for the UI to show required/recommended fields before submission.
 */
export async function GET(request, { params }) {
  return withApiHardening(
    request,
    { route: "material-publish", rateLimit: { limit: 60, windowMs: 60_000 } },
    async (requestLogger) => {
      try {
        const materialId = (await params)?.id;
        if (!materialId) {
          return NextResponse.json({ error: "Material not found" }, { status: 404 });
        }

        const user = await getUserFromCookie(request);
        if (!user) {
          return NextResponse.json({ error: "Authentication required" }, { status: 401 });
        }

        const userAddress = user.walletAddress || user.address || user.id;
        if (!userAddress) {
          return NextResponse.json({ error: "No wallet address on account" }, { status: 400 });
        }

        const db = await getDb();
        const material = await db.collection("materials").findOne({
          _id: ObjectId.isValid(materialId) ? new ObjectId(materialId) : materialId,
          deletedAt: null,
        });

        // Return checklist even if material not found (shows all fields as missing)
        const checklist = getPublishingChecklist(material);

        // Ownership check for determining if user can publish
        const owner = material?.userAddress || material?.ownerAddress;
        const isOwner = material && owner && String(owner).toLowerCase() === String(userAddress).toLowerCase();

        return NextResponse.json({
          materialId,
          canPublish: isOwner && checklist.missingRequired.length === 0,
          isOwner,
          published: material?.status === "published" || false,
          checklist,
        });
      } catch (err) {
        (requestLogger || logger).error({ err }, "Publish checklist error");
        return NextResponse.json({ error: "Server error" }, { status: 500 });
      }
    }
  );
}
