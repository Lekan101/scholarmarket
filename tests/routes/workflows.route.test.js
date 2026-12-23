import { beforeEach, describe, expect, it, vi } from "vitest";

const { getWorkflowsByUser } = vi.hoisted(() => ({ getWorkflowsByUser: vi.fn() }));

vi.mock("@/lib/api/audit", () => ({ auditLog: vi.fn() }));
vi.mock("@/lib/backend/workflowOrchestrator", () => ({ getWorkflowsByUser }));

import { GET } from "@/app/api/workflows/route";
import { resetRateLimits } from "@/lib/api/rateLimit";

const get = (query) =>
  GET(new Request(`http://localhost:3000/api/workflows?userAddress=GUSER${query}`));

describe("GET /api/workflows pagination", () => {
  beforeEach(() => {
    resetRateLimits();
    getWorkflowsByUser.mockReset().mockResolvedValue([]);
  });

  it.each([
    ["limit", "abc"],
    ["limit", "-1"],
    ["limit", "0"],
    ["limit", "1.5"],
    ["skip", "abc"],
    ["skip", "-1"],
  ])("rejects %s=%s with 400", async (name, value) => {
    const res = await get(`&${name}=${value}`);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain(`${name} must be an integer`);
    expect(getWorkflowsByUser).not.toHaveBeenCalled();
  });

  it.each([
    ["", { limit: 50, skip: 0 }],
    ["&limit=10&skip=20", { limit: 10, skip: 20 }],
    ["&limit=1000&skip=1000", { limit: 100, skip: 1000 }],
  ])("queries with the expected range for '%s'", async (query, range) => {
    const res = await get(query);
    expect(res.status).toBe(200);
    expect(getWorkflowsByUser).toHaveBeenCalledWith("GUSER", expect.objectContaining(range));
  });
});
