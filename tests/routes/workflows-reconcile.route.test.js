import { beforeEach, describe, expect, it, vi } from "vitest";
import { ObjectId } from "mongodb";

const state = vi.hoisted(() => ({ workflows: [], syncEvents: [], role: "admin" }));

vi.mock("@/lib/api/audit", () => ({ auditLog: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({
  verifyDashboardToken: async () => ({ valid: true, payload: { sub: "tester", role: state.role } }),
}));
vi.mock("@/lib/mongodb", () => ({
  getDb: async () => ({
    collection: (name) => {
      const rows = { sync_state: state.workflows, sync_events: state.syncEvents }[name] ?? [];
      const byId = ({ _id }) => rows.find((row) => row._id.equals(_id)) ?? null;
      return {
        findOne: async (filter) =>
          filter._id ? byId(filter) : (rows.find((row) => row.txHash === filter.txHash) ?? null),
        findOneAndUpdate: async (filter, { $set }) => {
          const row = byId(filter);
          return row && Object.assign(row, $set);
        },
        updateOne: async () => ({ matchedCount: 0 }),
        // Only used to list workflows that need reconciling.
        find: () => ({
          sort: () => ({ limit: () => ({ toArray: async () => rows.map((row) => ({ ...row })) }) }),
        }),
      };
    },
  }),
}));

import { POST } from "@/app/api/workflows/reconcile/route";
import { resetRateLimits } from "@/lib/api/rateLimit";

function addWorkflow(fields = {}) {
  const workflow = {
    _id: new ObjectId(),
    type: "purchase",
    state: "submitted",
    metadata: { txHash: "tx-1" },
    retries: 0,
    maxRetries: 5,
    ...fields,
  };
  state.workflows.push(workflow);
  return workflow;
}

function post(body, { token = "session" } = {}) {
  return POST(
    new Request("http://localhost:3000/api/workflows/reconcile", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    })
  );
}

describe("POST /api/workflows/reconcile", () => {
  beforeEach(() => {
    resetRateLimits();
    state.workflows = [];
    state.syncEvents = [{ txHash: "tx-1" }];
    state.role = "admin";
  });

  it("confirms a stuck workflow whose transaction is indexed", async () => {
    const workflow = addWorkflow();

    const res = await post({ workflowId: workflow._id.toString() });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(workflow.state).toBe("confirmed");
    expect(body.jobId).toMatch(/^[0-9a-f-]{36}$/);
    expect(body).toMatchObject({ success: true, processed: 1, changed: 1, failed: 0 });
    expect(body.results[0]).toMatchObject({ previousState: "submitted", state: "confirmed" });
  });

  it("reports why a workflow is still waiting", async () => {
    const workflow = addWorkflow({ metadata: { txHash: "tx-unknown" } });

    const body = await (await post({ workflowId: workflow._id.toString() })).json();

    expect(workflow.retries).toBe(1);
    expect(body).toMatchObject({ processed: 1, changed: 0 });
    expect(body.results[0].reason).toBe("Transaction not yet indexed");
  });

  it("runs all workflows and keeps going when one fails", async () => {
    const broken = addWorkflow({ type: "unknown" });
    const stuck = addWorkflow({ state: "needs_reconciliation" });

    const body = await (await post({ runAll: true })).json();

    expect(body).toMatchObject({ success: false, processed: 2, changed: 1, failed: 1 });
    expect(broken.state).toBe("submitted");
    expect(stuck.state).toBe("confirmed");
  });

  it("does not touch a workflow that is already confirmed", async () => {
    const workflow = addWorkflow({ state: "confirmed", metadata: { txHash: "tx-unknown" } });

    const body = await (await post({ workflowId: workflow._id.toString() })).json();

    expect(body).toMatchObject({ processed: 1, changed: 0 });
    expect(workflow.retries).toBe(0);
  });

  it.each(["student", "creator", "institution_admin"])("returns 403 for %s", async (role) => {
    state.role = role;
    const workflow = addWorkflow();

    const res = await post({ workflowId: workflow._id.toString() });

    expect(res.status).toBe(403);
    expect(workflow.state).toBe("submitted");
  });

  it("returns 401 without a session", async () => {
    expect((await post({ runAll: true }, { token: null })).status).toBe(401);
  });

  it("rejects unusable requests", async () => {
    expect((await post({})).status).toBe(400);
    expect((await post({ workflowId: "nope" })).status).toBe(400);
    expect((await post({ workflowId: new ObjectId().toString() })).status).toBe(404);
  });
});
