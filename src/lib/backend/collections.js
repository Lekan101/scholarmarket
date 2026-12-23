import { ObjectId } from "mongodb";

// Collection views expose catalog metadata only, never download locations.
export async function collectionMaterials(db, collections) {
  const ids = [...new Set(collections.flatMap((item) => item.materialIds || []))];
  if (!ids.length) return [];
  return db.collection("materials").find({
    _id: { $in: ids.flatMap((id) => ObjectId.isValid(id) ? [new ObjectId(id), id] : [id]) },
    visibility: "public",
    deletedAt: null,
  }, { projection: { title: 1, description: 1, price: 1, assetCode: 1, currency: 1 } }).toArray();
}

export function withCollectionMaterials(collection, materials, isOwner = true) {
  const included = materials.filter((material) => (collection.materialIds || []).includes(String(material._id)));
  const { creatorId, ...safe } = collection;
  return { ...safe, ...(isOwner ? { creatorId } : {}), isOwner, materials: included };
}
