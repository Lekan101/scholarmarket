import { ObjectId } from "mongodb";
import { HttpError, ValidationError } from "@/lib/api/validation";

function normalizeIds(materialIds) {
  if (!Array.isArray(materialIds) || materialIds.length < 2) {
    throw new ValidationError("A bundle must include at least two materials.");
  }
  const unique = [...new Set(materialIds.map((id) => String(id).trim()).filter(Boolean))];
  if (unique.length < 2) {
    throw new ValidationError("A bundle must include at least two distinct materials.");
  }
  return unique;
}

function toObjectIds(ids) {
  return ids.map((id) => (ObjectId.isValid(id) ? new ObjectId(id) : id));
}

export async function createBundle(
  db,
  { creatorAddress, title, materialIds, price, asset = "XLM" },
) {
  const normalizedCreator = String(creatorAddress || "").trim();
  if (!normalizedCreator) {
    throw new ValidationError("Creator address is required.");
  }
  const normalizedIds = normalizeIds(materialIds);
  const numericPrice = Number(price);
  if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
    throw new ValidationError("Bundle price must be greater than zero.");
  }

  const materials = await db
    .collection("materials")
    .find({ _id: { $in: toObjectIds(normalizedIds) } })
    .toArray();

  if (materials.length !== normalizedIds.length) {
    throw new HttpError("One or more included materials were not found.", 404);
  }

  let totalIndividualPrice = 0;
  for (const mat of materials) {
    const owner = mat.userAddress || mat.ownerAddress || mat.creatorAddress;
    if (owner !== normalizedCreator) {
      throw new HttpError("You can only bundle materials you own.", 403);
    }
    if (mat.status === "archived" || mat.archived === true) {
      throw new ValidationError("Archived materials cannot be added to a new bundle.");
    }
    totalIndividualPrice += Number(mat.price || 0);
  }

  if (numericPrice >= totalIndividualPrice) {
    throw new ValidationError(
      "Bundle price must be strictly lower than the sum of the included material prices.",
    );
  }

  const doc = {
    creatorAddress: normalizedCreator,
    title: String(title || "Study Bundle").trim(),
    materialIds: normalizedIds,
    price: numericPrice,
    asset: String(asset || "XLM").toUpperCase(),
    status: "active",
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const result = await db.collection("bundles").insertOne(doc);
  return { ...doc, _id: result.insertedId };
}

export async function listCreatorBundles(db, creatorAddress) {
  return db
    .collection("bundles")
    .find({ creatorAddress: String(creatorAddress || "").trim() })
    .sort({ createdAt: -1 })
    .toArray();
}

export async function getPublicBundleById(db, bundleId) {
  const queryId = ObjectId.isValid(bundleId) ? new ObjectId(bundleId) : bundleId;
  const bundle = await db.collection("bundles").findOne({ _id: queryId });
  if (!bundle || bundle.status === "archived") {
    throw new HttpError("Bundle not found.", 404);
  }
  const materials = await db
    .collection("materials")
    .find({ _id: { $in: toObjectIds(bundle.materialIds || []) } })
    .toArray();
  return { ...bundle, materials };
}

export async function updateCreatorBundle(db, bundleId, creatorAddress, updates) {
  const queryId = ObjectId.isValid(bundleId) ? new ObjectId(bundleId) : bundleId;
  const existing = await db.collection("bundles").findOne({ _id: queryId });
  if (!existing) {
    throw new HttpError("Bundle not found.", 404);
  }
  if (existing.creatorAddress !== creatorAddress) {
    throw new HttpError("Forbidden", 403);
  }

  const nextFields = { updatedAt: new Date() };
  if (updates.title !== undefined) nextFields.title = String(updates.title).trim();
  if (updates.status === "active" || updates.status === "archived") {
    nextFields.status = updates.status;
  }
  if (updates.price !== undefined) {
    const p = Number(updates.price);
    if (!Number.isFinite(p) || p <= 0) {
      throw new ValidationError("Bundle price must be greater than zero.");
    }
    nextFields.price = p;
  }

  await db.collection("bundles").updateOne({ _id: queryId }, { $set: nextFields });
  return db.collection("bundles").findOne({ _id: queryId });
}

export async function deleteCreatorBundle(db, bundleId, creatorAddress) {
  const queryId = ObjectId.isValid(bundleId) ? new ObjectId(bundleId) : bundleId;
  const existing = await db.collection("bundles").findOne({ _id: queryId });
  if (!existing) {
    throw new HttpError("Bundle not found.", 404);
  }
  if (existing.creatorAddress !== creatorAddress) {
    throw new HttpError("Forbidden", 403);
  }
  await db.collection("bundles").deleteOne({ _id: queryId });
  return { deleted: true };
}

/**
 * Purchases a bundle atomically and grants an entitlement for every included material.
 * Buyers who already own any material in the bundle are blocked with 409 Conflict
 * to prevent duplicate purchases.
 */
export async function purchaseBundle(db, { bundleId, buyerAddress, txHash }) {
  const normalizedBuyer = String(buyerAddress || "").trim();
  if (!normalizedBuyer) {
    throw new ValidationError("Buyer address is required.");
  }

  const bundle = await getPublicBundleById(db, bundleId);
  const materialIds = bundle.materialIds || [];

  const existingEntitlement = await db.collection("purchases").findOne({
    buyerAddress: normalizedBuyer,
    materialId: { $in: materialIds },
    status: { $in: ["completed", "confirmed"] },
  });

  if (existingEntitlement) {
    throw new HttpError(
      "Buyer already owns one or more materials in this bundle.",
      409,
    );
  }

  const now = new Date();
  const entitlements = materialIds.map((materialId) => ({
    bundleId: String(bundle._id),
    materialId: String(materialId),
    buyerAddress: normalizedBuyer,
    creatorAddress: bundle.creatorAddress,
    asset: bundle.asset,
    bundlePrice: bundle.price,
    txHash: txHash || null,
    status: "completed",
    purchasedAt: now,
    createdAt: now,
  }));

  await db.collection("purchases").insertMany(entitlements, { ordered: true });
  return {
    bundleId: String(bundle._id),
    buyerAddress: normalizedBuyer,
    entitlementCount: entitlements.length,
    materialIds,
  };
}
