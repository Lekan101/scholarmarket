import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const {
  mockGetDb,
  mockRunIndexerBatch,
  mockCreateJsonRpcEventSource,
  mockLogger,
} = vi.hoisted(() => ({
  mockGetDb: vi.fn(),
  mockRunIndexerBatch: vi.fn(),
  mockCreateJsonRpcEventSource: vi.fn(),
  mockLogger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock("@/lib/cache/redis", () => ({ acquireLeaderLock: vi.fn(async () => ({ releaseLock: vi.fn(async () => {}) })) }));

vi.mock("@/lib/mongodb", () => ({
  getDb: mockGetDb,
}));

vi.mock("@/lib/indexer/stellarIndexer", () => ({
  runIndexerBatch: mockRunIndexerBatch,
  createJsonRpcEventSource: mockCreateJsonRpcEventSource,
  reprocessDeadLetters: vi.fn().mockResolvedValue({ reprocessed: [] }),
}));

vi.mock("@/lib/logger", () => ({
  logger: mockLogger,
}));

vi.mock("@/lib/config/chain", () => ({
  PURCHASE_MANAGER_CONTRACT_ID: "CPURCHASE123",
  MATERIAL_REGISTRY_CONTRACT_ID: "CREGISTRY456",
  STELLAR_RPC_URL: "https://soroban-testnet.stellar.org",
}));

async function loadRouteWithSecret(secret) {
  vi.resetModules();
  if (secret === undefined) {
    delete process.env.INDEXER_SECRET;
  } else {
    process.env.INDEXER_SECRET = secret;
  }
  return import("@/app/api/indexer/route");
}

function makeRequest(method = "GET", headers = {}) {
  return new Request("http://localhost:3000/api/indexer", {
    method,
    headers,
  });
}

describe("/api/indexer route", () => {
  const originalSecret = process.env.INDEXER_SECRET;

  beforeEach(() => {
    vi.clearAllMocks();
    mockCreateJsonRpcEventSource.mockReturnValue({ fetchEvents: vi.fn() });
  });

  afterEach(() => {
    if (originalSecret === undefined) {
      delete process.env.INDEXER_SECRET;
    } else {
      process.env.INDEXER_SECRET = originalSecret;
    }
  });

  describe("authentication", () => {
    it("rejects GET and POST with 401 when INDEXER_SECRET is set and headers are missing", async () => {
      const { GET, POST } = await loadRouteWithSecret("top-secret-token");

      const getRes = await GET(makeRequest("GET"));
      expect(getRes.status).toBe(401);
      expect(await getRes.json()).toEqual({ error: "Unauthorized" });

      const postRes = await POST(makeRequest("POST"));
      expect(postRes.status).toBe(401);
      expect(await postRes.json()).toEqual({ error: "Unauthorized" });
      expect(mockGetDb).not.toHaveBeenCalled();
    });

    it("rejects wrong Bearer token and wrong x-indexer-secret header with 401", async () => {
      const { GET, POST } = await loadRouteWithSecret("top-secret-token");

      const wrongBearer = await POST(
        makeRequest("POST", { authorization: "Bearer wrong-token" })
      );
      expect(wrongBearer.status).toBe(401);

      const wrongLegacy = await GET(
        makeRequest("GET", { "x-indexer-secret": "wrong-token" })
      );
      expect(wrongLegacy.status).toBe(401);
    });

    it("accepts Authorization: Bearer <secret> on GET and POST", async () => {
      const { GET, POST } = await loadRouteWithSecret("top-secret-token");
      const mockDb = {
        collection: vi.fn().mockReturnValue({
          findOne: vi.fn().mockResolvedValue({
            _id: "stellar:events",
            cursor: "cursor-10",
            lastLedger: 12345,
            updatedAt: "2026-01-01T00:00:00.000Z",
          }),
        }),
      };
      mockGetDb.mockResolvedValue(mockDb);
      mockRunIndexerBatch.mockResolvedValue({
        applied: 3,
        skipped: 1,
        nextCursor: "cursor-11",
      });

      const getRes = await GET(
        makeRequest("GET", { authorization: "Bearer top-secret-token" })
      );
      expect(getRes.status).toBe(200);
      expect(await getRes.json()).toEqual({
        synced: true,
        cursor: "cursor-10",
        lastLedger: 12345,
        updatedAt: "2026-01-01T00:00:00.000Z",
      });

      const postRes = await POST(
        makeRequest("POST", { authorization: "Bearer top-secret-token" })
      );
      expect(postRes.status).toBe(200);
      expect(await postRes.json()).toEqual({
        ok: true,
        applied: 3,
        skipped: 1,
        nextCursor: "cursor-11",
      });
    });

    it("accepts legacy x-indexer-secret header on GET and POST", async () => {
      const { GET, POST } = await loadRouteWithSecret("legacy-secret");
      const mockDb = {
        collection: vi.fn().mockReturnValue({
          findOne: vi.fn().mockResolvedValue(null),
        }),
      };
      mockGetDb.mockResolvedValue(mockDb);
      mockRunIndexerBatch.mockResolvedValue({
        applied: 0,
        skipped: 0,
        nextCursor: null,
      });

      const getRes = await GET(
        makeRequest("GET", { "x-indexer-secret": "legacy-secret" })
      );
      expect(getRes.status).toBe(200);
      expect(await getRes.json()).toEqual({
        synced: false,
        cursor: null,
        lastLedger: null,
        updatedAt: null,
      });

      const postRes = await POST(
        makeRequest("POST", { "x-indexer-secret": "legacy-secret" })
      );
      expect(postRes.status).toBe(200);
      expect(await postRes.json()).toEqual({
        ok: true,
        applied: 0,
        skipped: 0,
        nextCursor: null,
      });
    });

    it("fails closed when INDEXER_SECRET is unset", async () => {
      const { POST } = await loadRouteWithSecret("");
      const response = await POST(makeRequest("POST"));
      expect(response.status).toBe(401);
      expect(mockGetDb).not.toHaveBeenCalled();
    });
  });

  describe("POST error paths and batch invocation", () => {
    it("returns 503 when the database connection fails", async () => {
      const { POST } = await loadRouteWithSecret("secret-123");
      mockGetDb.mockRejectedValue(new Error("MongoServerSelectionError"));

      const res = await POST(
        makeRequest("POST", { authorization: "Bearer secret-123" })
      );

      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ error: "Database unavailable" });
      expect(mockRunIndexerBatch).not.toHaveBeenCalled();
    });

    it("returns 500 with detail when runIndexerBatch throws", async () => {
      const { POST } = await loadRouteWithSecret("secret-123");
      mockGetDb.mockResolvedValue({ collection: vi.fn() });
      mockRunIndexerBatch.mockRejectedValue(new Error("RPC timeout"));

      const res = await POST(
        makeRequest("POST", { authorization: "Bearer secret-123" })
      );

      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({
        error: "Indexer batch failed",
        detail: "RPC timeout",
      });
    });

    it("passes mocked event source, db, source, and batch limit to runIndexerBatch", async () => {
      const { POST } = await loadRouteWithSecret("secret-123");
      const fakeDb = { collection: vi.fn() };
      const fakeEventSource = { fetchEvents: vi.fn() };
      mockGetDb.mockResolvedValue(fakeDb);
      mockCreateJsonRpcEventSource.mockReturnValue(fakeEventSource);
      mockRunIndexerBatch.mockResolvedValue({
        applied: 5,
        skipped: 2,
        nextCursor: "cursor-99",
      });

      const res = await POST(
        makeRequest("POST", { "x-indexer-secret": "secret-123" })
      );

      expect(res.status).toBe(200);
      expect(mockCreateJsonRpcEventSource).toHaveBeenCalledWith({
        rpcUrl: "https://soroban-testnet.stellar.org",
        contractId: ["CPURCHASE123", "CREGISTRY456"],
      });
      expect(mockRunIndexerBatch).toHaveBeenCalledWith({
        db: fakeDb,
        eventSource: fakeEventSource,
        source: "stellar",
        limit: 100,
      });
    });
  });

  describe("GET status error paths", () => {
    it("returns 500 when reading sync state fails", async () => {
      const { GET } = await loadRouteWithSecret("secret-123");
      mockGetDb.mockRejectedValue(new Error("DB offline"));

      const res = await GET(
        makeRequest("GET", { authorization: "Bearer secret-123" })
      );

      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ error: "Failed to read sync state" });
    });
  });
});
