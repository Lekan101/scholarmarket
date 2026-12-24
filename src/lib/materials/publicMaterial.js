// Protected storage references never belong in catalog or revision responses.
const privateFields = new Set(["cid", "ipfsCid", "fileHash", "storageKey", "fileUrl", "metadataUrl", "contentHash", "sha256Hash"]);
export function publicMaterial(value) {
  if (Array.isArray(value)) return value.map(publicMaterial);
  if (!value || typeof value !== "object" || value instanceof Date || value._bsontype) return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !privateFields.has(key)).map(([key, entry]) => [key, publicMaterial(entry)]));
}
