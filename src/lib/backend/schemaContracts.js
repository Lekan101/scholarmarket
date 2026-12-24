export const COLLECTIONS = {
  users: "users",
  materials: "materials",
  purchases: "purchases",
  entitlementCache: "entitlement_cache",
  syncState: "sync_state",
  syncEvents: "sync_events",
  collections: "collections",
  progress: "progress",
  deadLetterEvents: "dead_letter_events",
  materialHistory: "material_history",
  savedMaterials: "saved_materials",
  disputes: "disputes",
  sideEffectOutbox: "side_effect_outbox",
  auditLogs: "audit_logs",
  idempotencyKeys: "idempotency_keys",
};

/**
 * Indexes behind the marketplace catalog search. MongoDB allows one text index
 * per collection, so this one replaces the older title/description index.
 *
 * They are not part of REQUIRED_INDEXES: the first index migration creates that
 * list, and would fail on a database that still has the older text index.
 */
export const MATERIAL_SEARCH_INDEXES = [
  {
    keys: { subject: 1, price: 1, createdAt: -1 },
    options: { name: "materials_subject_price_created_idx" },
  },
  { keys: { creatorId: 1, status: 1 }, options: { name: "materials_creator_status_idx" } },
  {
    keys: {
      title: "text",
      tags: "text",
      subject: "text",
      author: "text",
      shortSummary: "text",
      description: "text",
    },
    options: {
      name: "materials_search_text_idx",
      weights: { title: 10, tags: 5, subject: 4, author: 3, shortSummary: 2, description: 1 },
      default_language: "english",
      // A material's own `language` field must not select the stemmer: values
      // MongoDB does not know would make the insert fail.
      language_override: "textSearchLanguage",
    },
  },
];

export const REQUIRED_INDEXES = {
  follows: [
    { keys: { follower: 1, creator: 1 }, options: { unique: true, name: "follows_pair_idx" } },
    { keys: { creator: 1, _id: 1 }, options: { name: "follows_creator_idx" } },
  ],
  users: [
    { keys: { email: 1 }, options: { unique: true } },
    { keys: { walletAddressLower: 1 }, options: { sparse: true } },
  ],
  materials: [
    { keys: { deletedAt: 1 }, options: { name: "materials_deletedAt_idx" } },
    { keys: { userAddress: 1, createdAt: -1 } },
    { keys: { userAddress: 1, createdAt: -1, _id: -1 } },
    { keys: { visibility: 1, createdAt: -1 } },
    { keys: { materialId: 1 }, options: { sparse: true } },
    { keys: { tokenId: 1 }, options: { unique: true, sparse: true } },
    { keys: { txHash: 1 }, options: { unique: true, sparse: true } },
    { keys: { updatedAt: -1 } },
    { keys: { category: 1 } },
    { keys: { subject: 1 } },
    { keys: { level: 1 } },
    { keys: { category: 1, subject: 1 } },
    {
      keys: { category: 1, price: 1 },
      options: { name: "materials_category_price_idx", background: true },
    },
    {
      keys: { category: 1, price: 1, title: 1, description: 1 },
      options: { name: "materials_search_compound_idx", background: true },
    },
    {
      keys: { creatorAddressLower: 1, status: 1, publishedAt: -1, _id: -1 },
      options: { name: "materials_feed_idx", background: true, sparse: true },
    },
  ],
  purchases: [
    { keys: { sellerAddress: 1, asset: 1, status: 1 }, options: { name: "purchase_creator_balance_idx" } },
    { keys: { buyerAddress: 1, createdAt: -1 } },
    { keys: { buyerAddress: 1, purchasedAt: -1, createdAt: -1, _id: -1 } },
    { keys: { materialId: 1, buyerAddress: 1 }, options: { unique: true, sparse: true } },
    { keys: { chainTxHash: 1, materialId: 1, buyerAddress: 1 }, options: { unique: true, sparse: true, name: "purchase_chain_identity_idx" } },
  ],
  entitlement_cache: [
    { keys: { buyerAddress: 1, materialId: 1 }, options: { unique: true } },
    { keys: { active: 1, updatedAt: -1 } },
  ],
  sync_state: [{ keys: { source: 1 }, options: { unique: true } }],
  collections: [
    { keys: { shareSlug: 1 }, options: { unique: true, sparse: true, name: "collections_share_slug_idx" } },
    { keys: { creatorId: 1, createdAt: -1 } },
  ],
  progress: [
    { keys: { userId: 1, materialId: 1 }, options: { unique: true } },
    { keys: { completedAt: -1 } },
  ],
  dead_letter_events: [
    { keys: { status: 1 } },
    { keys: { status: 1, nextAttemptAt: 1 }, options: { name: "dead_letter_retry_due_idx" } },
    { keys: { retryCount: 1 } },
  ],
  material_history: [
    { keys: { materialId: 1, updatedAt: -1 } },
    { keys: { updatedBy: 1 } },
  ],
  saved_materials: [
    { keys: { walletAddress: 1, savedAt: -1 } },
    { keys: { walletAddress: 1, materialId: 1 }, options: { unique: true } },
  ],
  disputes: [{ keys: { createdAt: -1, _id: -1 } }],
  side_effect_outbox: [
    {
      keys: { status: 1, nextAttemptAt: 1, createdAt: 1 },
      options: { name: "outbox_poll_idx", background: true },
    },
    {
      keys: { deliveryId: 1 },
      options: { name: "outbox_delivery_id_idx", unique: true, background: true },
    },
    {
      keys: { sourceAggregate: 1, sourceId: 1 },
      options: { name: "outbox_source_idx", background: true },
    },
    {
      keys: { status: 1, leaseExpiresAt: 1 },
      options: { name: "outbox_lease_idx", background: true, sparse: true },
    },
  ],
  audit_logs: [
    { keys: { actor: 1 }, options: { name: "audit_actor_idx", background: true } },
    { keys: { action: 1 }, options: { name: "audit_action_idx", background: true } },
    {
      keys: { createdAt: -1 },
      options: { name: "audit_createdAt_idx", background: true },
    },
  ],
  idempotency_keys: [
    { keys: { key: 1 }, options: { unique: true, name: "idempotency_key_unique_idx" } },
    { keys: { createdAt: 1 }, options: { expireAfterSeconds: 86400, name: "idempotency_createdAt_ttl_idx" } },
  ],
};

export function applyTimestamps(record, now = new Date()) {
  const timestamp = now instanceof Date ? now : new Date(now);
  return {
    ...record,
    createdAt: record.createdAt || timestamp,
    updatedAt: timestamp,
  };
}

export const EDITABLE_MATERIAL_FIELDS = [
  "title",
  "description",
  "price",
  "usageRights",
  "visibility",
  "thumbnailUrl",
  "category",
  "subject",
  "level",
];

export const IMMUTABLE_MATERIAL_FIELDS = [
  "storageKey",
  "userAddress",
  "materialId",
  "createdAt",
];

export function buildMaterialHistoryEntry({ materialId, previousDoc, update, updatedBy, changeReason, source }) {
  const changes = {};
  for (const key of EDITABLE_MATERIAL_FIELDS) {
    if (key in update && update[key] !== previousDoc?.[key]) {
      changes[key] = { from: previousDoc?.[key], to: update[key] };
    }
  }
  return {
    materialId,
    changes,
    version: (previousDoc?.version || 1) + 1,
    updatedBy,
    updatedAt: new Date(),
    changeReason: changeReason || null,
    source: source || "creator",
  };
}
