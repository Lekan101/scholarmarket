import {
  buildMarketplaceDiscoveryQuery,
  buildMarketplaceSort,
  sanitizeString,
} from "./marketplaceDiscovery.js";

/** Lower bounds of the price facet. The last bracket has no upper bound. */
const PRICE_BOUNDARIES = [0, 5, 10, 25, 50];
const MAX_FACET_VALUES = 50;
const SLOW_QUERY_MS = 50;
const INDEX_NOT_FOUND = 27;

const VOCABULARY_TTL_MS = 10 * 60_000;
const VOCABULARY_MAX_MATERIALS = 20_000;
const MIN_PARTIAL_LENGTH = 3;
const MIN_TYPO_LENGTH = 5;

/** Lower bound of the bracket a price falls in, null without a usable price. */
const PRICE_BRACKET = {
  $cond: [
    { $isNumber: "$price" },
    {
      $switch: {
        branches: [...PRICE_BOUNDARIES]
          .reverse()
          .map((min) => ({ case: { $gte: ["$price", min] }, then: min })),
        default: null,
      },
    },
    null,
  ],
};

/**
 * Catalog search as one aggregation: the filters run once in `$match`, and
 * `$facet` derives the page, the total and the facet counts from that result.
 * Only the fields those steps need go through it. Full documents are loaded for
 * the requested page alone.
 */
export function buildMaterialSearchPipeline(
  searchParams,
  { page = 1, pageSize = 12, searchMode = "text", now } = {}
) {
  const query = buildMarketplaceDiscoveryQuery(searchParams, { now, searchMode });
  const sortBy = searchParams.get("sortBy");
  const byRelevance = Boolean(query.$text) && (!sortBy || sortBy === "relevance");
  const sort = byRelevance ? { searchScore: -1, createdAt: -1 } : buildMarketplaceSort(sortBy);

  return [
    { $match: query },
    {
      $project: {
        ...Object.fromEntries(
          ["subject", "category", "price", ...Object.keys(sort)].map((field) => [field, 1])
        ),
        ...(byRelevance ? { searchScore: { $meta: "textScore" } } : {}),
      },
    },
    {
      $facet: {
        items: [
          // _id breaks ties, so an item cannot show up on two pages.
          { $sort: { ...sort, _id: -1 } },
          { $skip: (page - 1) * pageSize },
          { $limit: pageSize },
          { $lookup: { from: "materials", localField: "_id", foreignField: "_id", as: "material" } },
          { $unwind: "$material" },
          { $replaceRoot: { newRoot: "$material" } },
        ],
        // One pass counts everything. toFacets() adds the groups up per facet.
        groups: [
          {
            $group: {
              _id: { subject: "$subject", category: "$category", price: PRICE_BRACKET },
              count: { $sum: 1 },
            },
          },
        ],
      },
    },
  ];
}

function toFacetValues(counts) {
  return [...counts]
    .filter(([value]) => value !== undefined && value !== null && value !== "")
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count || String(a.value).localeCompare(String(b.value)))
    .slice(0, MAX_FACET_VALUES);
}

function toFacets(groups) {
  const counts = { subject: new Map(), category: new Map(), price: new Map() };
  let total = 0;
  for (const { _id, count } of groups) {
    total += count;
    for (const [facet, values] of Object.entries(counts)) {
      values.set(_id[facet], (values.get(_id[facet]) ?? 0) + count);
    }
  }
  return {
    total,
    facets: {
      subjects: toFacetValues(counts.subject),
      categories: toFacetValues(counts.category),
      priceBrackets: PRICE_BOUNDARIES.map((min, index) => ({
        min,
        max: PRICE_BOUNDARIES[index + 1] ?? null,
        count: counts.price.get(min) ?? 0,
      })),
    },
  };
}

function toWords(text) {
  return String(text ?? "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

/** Counts the words used by public materials, for correcting searches. */
async function loadVocabulary(materials) {
  const vocabulary = new Map();
  const cursor = materials
    .find({ status: "published", visibility: "public", deletedAt: null })
    .project({ _id: 0, title: 1, tags: 1, subject: 1, author: 1, shortSummary: 1, description: 1 })
    .sort({ createdAt: -1 })
    .limit(VOCABULARY_MAX_MATERIALS)
    .allowDiskUse();
  for await (const material of cursor) {
    for (const word of toWords(Object.values(material).flat().join(" "))) {
      vocabulary.set(word, (vocabulary.get(word) ?? 0) + 1);
    }
  }
  return vocabulary;
}

const vocabularies = new Map();

function getVocabulary(materials) {
  const cached = vocabularies.get(materials.namespace);
  if (cached && cached.expiresAt > Date.now()) return cached.words;

  const words = loadVocabulary(materials);
  vocabularies.set(materials.namespace, { words, expiresAt: Date.now() + VOCABULARY_TTL_MS });
  words.catch(() => vocabularies.delete(materials.namespace));
  return words;
}

/** One wrong, missing or extra character, or two neighbours swapped. */
function isOneTypoApart(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let start = 0;
  while (start < a.length && a[start] === b[start]) start += 1;
  const restA = a.slice(start);
  const restB = b.slice(start);
  return (
    restA.slice(1) === restB.slice(1) ||
    restA.slice(1) === restB ||
    restA === restB.slice(1) ||
    (restA[0] === restB[1] && restA[1] === restB[0] && restA.slice(2) === restB.slice(2))
  );
}

/** The known word closest to `word`: itself, one containing it, or one typo away. */
function closestWord(word, vocabulary) {
  if (vocabulary.has(word)) return word;

  let best = null;
  for (const [candidate, count] of vocabulary) {
    let rank;
    if (word.length >= MIN_PARTIAL_LENGTH && candidate.startsWith(word)) rank = 0;
    else if (word.length >= MIN_PARTIAL_LENGTH && candidate.includes(word)) rank = 1;
    else if (word.length >= MIN_TYPO_LENGTH && isOneTypoApart(word, candidate)) rank = 2;
    else continue;

    if (!best || rank < best.rank || (rank === best.rank && count > best.count)) {
      best = { candidate, rank, count };
    }
  }
  return best?.candidate ?? null;
}

/** Returns the search with partial and misspelled words replaced, or null. */
async function correctSearch(materials, search) {
  const words = toWords(search);
  if (words.length === 0) return null;
  const vocabulary = await getVocabulary(materials);
  const corrected = words.map((word) => closestWord(word, vocabulary));
  if (corrected.includes(null) || corrected.join(" ") === words.join(" ")) return null;
  return corrected.join(" ");
}

/**
 * Runs the catalog search.
 *
 * Searches go through the text index. One that finds nothing is repeated with
 * partial and misspelled words replaced by the closest word in the catalog
 * (`searchMode: "fuzzy"`). Without a text index the search falls back to
 * matching the phrase with a regular expression.
 */
export async function searchMaterials(db, searchParams, { page, pageSize, logger } = {}) {
  const materials = db.collection("materials");
  const run = async (params, searchMode) => {
    const pipeline = buildMaterialSearchPipeline(params, { page, pageSize, searchMode });
    const [result] = await materials.aggregate(pipeline).toArray();
    return result;
  };

  const startedAt = performance.now();
  const search = sanitizeString(searchParams.get("search"), { maxLength: 120 });
  let searchMode = "text";
  let result;
  try {
    result = await run(searchParams, searchMode);
    if (search && result.groups.length === 0) {
      const corrected = await correctSearch(materials, search);
      if (corrected) {
        searchMode = "fuzzy";
        const params = new URLSearchParams(searchParams);
        params.set("search", corrected);
        result = await run(params, "text");
      }
    }
  } catch (error) {
    if (error?.code !== INDEX_NOT_FOUND) throw error;
    logger?.warn({ err: error }, "Material text index is missing, run the migrations");
    searchMode = "regex";
    result = await run(searchParams, searchMode);
  }

  const { total, facets } = toFacets(result.groups);
  const durationMs = Math.round(performance.now() - startedAt);
  logger?.[durationMs > SLOW_QUERY_MS ? "warn" : "info"](
    { durationMs, searchMode, total, slow: durationMs > SLOW_QUERY_MS },
    "Material search executed"
  );

  return {
    items: result.items,
    total,
    facets,
    searchMode,
    durationMs,
  };
}
