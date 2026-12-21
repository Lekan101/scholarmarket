import { NextResponse } from "next/server";
import { ObjectId } from "mongodb";
import { auditLog } from "@/lib/api/audit";
import { withApiHardening } from "@/lib/api/hardening";
import { verifyAdminAuth } from "@/lib/auth/adminAuth";
import {
  getWorkflowsNeedingReconciliation,
  updateWorkflowState,
  WORKFLOW_STATES,
  WORKFLOW_TYPES,
} from "@/lib/backend/workflowOrchestrator";
import {
  processMaterialRegistration,
  processPurchase,
} from "@/lib/backend/workflowWorker";

export const dynamic = "force-dynamic";

/**
 * POST /api/workflows/reconcile
 * Trigger reconciliation for pending workflows. Admin-only.
 *
 * Body:
 * - workflowId (optional): Specific workflow to reconcile.
 * - runAll (optional): Run reconciliation for all pending workflows (up to 100).
 */
export async function POST(request) {
  return withApiHardening(
    request,
    { route: "workflows/reconcile", rateLimit: { limit: 10, windowMs: 60_000 } },
    async () => {
      // Admin-only gate.
      const auth = await verifyAdminAuth(request);
      if (!auth.authorized) {
        return NextResponse.json({ error: auth.error || "Forbidden" }, { status: auth.status || 403 });
      }

      try {
        const body = await request.json();
        const { workflowId, runAll = false } = body;

        if (!workflowId && !runAll) {
          return NextResponse.json(
            { error: "Either workflowId or runAll must be provided" },
            { status: 400 }
          );
        }

        if (workflowId) {
          if (!ObjectId.isValid(workflowId)) {
            return NextResponse.json({ error: "Invalid workflowId" }, { status: 400 });
          }

          const { getDb } = await import("@/lib/mongodb");
          const db = await getDb();
          const workflow = await db
            .collection("sync_state")
            .findOne({ _id: new ObjectId(workflowId) });

          if (!workflow) {
            return NextResponse.json({ error: "Workflow not found" }, { status: 404 });
          }

          // Run the appropriate reconciler synchronously and return the result.
          if (workflow.type === WORKFLOW_TYPES.MATERIAL_REGISTRATION) {
            await processMaterialRegistration(workflow);
          } else if (workflow.type === WORKFLOW_TYPES.PURCHASE) {
            await processPurchase(workflow);
          } else {
            await updateWorkflowState(workflow._id, WORKFLOW_STATES.NEEDS_RECONCILIATION, {
              retryError: `Unknown workflow type: ${workflow.type}`,
            });
          }

          // Re-fetch to return the updated state.
          const updated = await db
            .collection("sync_state")
            .findOne({ _id: new ObjectId(workflowId) });

          auditLog({
            event: "reconciliation_triggered",
            route: "workflows/reconcile",
            method: "POST",
            status: 200,
            actor: auth.user?.sub,
            workflowId,
          });

          return NextResponse.json({
            success: true,
            jobId: workflowId,
            state: updated?.state,
          });
        }

        // runAll: reconcile up to 100 stuck workflows.
        const workflows = await getWorkflowsNeedingReconciliation({ limit: 100 });

        const results = await Promise.allSettled(
          workflows.map(async (wf) => {
            if (wf.type === WORKFLOW_TYPES.MATERIAL_REGISTRATION) {
              await processMaterialRegistration(wf);
            } else if (wf.type === WORKFLOW_TYPES.PURCHASE) {
              await processPurchase(wf);
            }
            return String(wf._id);
          })
        );

        const succeeded = results.filter((r) => r.status === "fulfilled").map((r) => r.value);
        const failed = results
          .filter((r) => r.status === "rejected")
          .map((r, i) => ({ id: String(workflows[i]._id), reason: r.reason?.message }));

        auditLog({
          event: "reconciliation_triggered",
          route: "workflows/reconcile",
          method: "POST",
          status: 200,
          actor: auth.user?.sub,
          runAll: true,
          total: workflows.length,
          succeeded: succeeded.length,
          failed: failed.length,
        });

        return NextResponse.json({
          success: true,
          total: workflows.length,
          succeeded: succeeded.length,
          failed: failed.length,
          failedIds: failed,
        });
      } catch (err) {
        auditLog({
          event: "reconciliation_failed",
          route: "workflows/reconcile",
          method: "POST",
          status: 500,
          reason: err.message,
        });
        return NextResponse.json({ error: "Reconciliation failed" }, { status: 500 });
      }
    }
  );
}
