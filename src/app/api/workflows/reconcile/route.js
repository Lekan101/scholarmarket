import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { auditLog } from "@/lib/api/audit";
import { withApiHardening } from "@/lib/api/hardening";
import { withAuth } from "@/lib/middleware/rbac";
import { getWorkflow, getWorkflowsNeedingReconciliation } from "@/lib/backend/workflowOrchestrator";
import { reconcileWorkflows } from "@/lib/backend/workflowWorker";

export const dynamic = "force-dynamic";

const ROUTE = "workflows/reconcile";
const ADMIN_ROLES = ["admin", "super_admin"];
const MAX_WORKFLOWS_PER_RUN = 100;

function badRequest(error) {
  return NextResponse.json({ error }, { status: 400 });
}

const reconcile = withAuth(async (request, _context, user) => {
  try {
    const body = await request.json().catch(() => null);
    const { workflowId, runAll = false } = body ?? {};

    let workflows;
    if (workflowId) {
      if (typeof workflowId !== "string" || !ObjectId.isValid(workflowId)) {
        return badRequest("workflowId is not a valid workflow ID");
      }
      const workflow = await getWorkflow(new ObjectId(workflowId));
      if (!workflow) {
        return NextResponse.json({ error: "Workflow not found" }, { status: 404 });
      }
      workflows = [workflow];
    } else if (runAll === true) {
      workflows = await getWorkflowsNeedingReconciliation({ limit: MAX_WORKFLOWS_PER_RUN });
    } else {
      return badRequest("Either workflowId or runAll must be provided");
    }

    const jobId = randomUUID();
    const results = await reconcileWorkflows(workflows);
    const failed = results.filter((result) => result.failed).length;

    auditLog({
      event: "reconciliation_completed",
      route: ROUTE,
      method: "POST",
      status: 200,
      actor: user.sub,
      eventId: jobId,
      target: workflowId,
      reason: failed > 0 ? `${failed} of ${results.length} workflows failed` : undefined,
    });

    return NextResponse.json({
      success: failed === 0,
      jobId,
      processed: results.length,
      changed: results.filter((result) => result.changed).length,
      failed,
      results,
    });
  } catch (err) {
    auditLog({
      event: "reconciliation_failed",
      route: ROUTE,
      method: "POST",
      status: 500,
      reason: err.message,
    });
    return NextResponse.json({ error: "Reconciliation failed" }, { status: 500 });
  }
}, ADMIN_ROLES);

/**
 * POST /api/workflows/reconcile (admins only)
 * Run reconciliation for stuck workflows and report what happened to each one.
 *
 * Body:
 * - workflowId (optional): Specific workflow to reconcile
 * - runAll (optional): Reconcile the workflows that need it, up to 100 per call
 */
export async function POST(request) {
  return withApiHardening(
    request,
    { route: ROUTE, rateLimit: { limit: 10, windowMs: 60_000 } },
    () => reconcile(request)
  );
}
