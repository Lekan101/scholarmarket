"use client";

import React from "react";
import "./moderation.css";
import { withAdminGuard } from "@/lib/auth/adminAuth";
import useConfirm from "@/hooks/useConfirm";
import { useToast } from "@/hooks/useToast";
import { useModerationQueue, useResolveReport } from "@/hooks/api/useModeration";

function ModerationDashboard() {
  const queue = useModerationQueue();
  const resolveReport = useResolveReport();
  const { confirm, dialog } = useConfirm();
  const toast = useToast();

  const resolve = async (reportId, action) => {
    const confirmed = await confirm({
      title: `${action === "delist" ? "Delist" : "Dismiss"} report`,
      description: "This action will be recorded in the admin audit trail.",
      confirmLabel: action === "delist" ? "Delist" : "Dismiss",
      danger: action === "delist",
    });
    if (!confirmed) return;
    try {
      await resolveReport.mutateAsync({ reportId, action });
      toast.show({ title: "Moderation updated", message: `Report ${action}ed.`, type: "success" });
    } catch {
      // The mutation error is rendered below so the page remains actionable.
    }
  };

  if (queue.error?.status === 401 || queue.error?.status === 403) {
    return <section className="admin-moderation"><h2 className="title">Access denied</h2><p className="empty">Content moderation is available to administrators only.</p></section>;
  }
  if (queue.isLoading) {
    return <section className="admin-moderation"><h2 className="title">Content Moderation Dashboard</h2><p className="loading">Loading flagged content...</p></section>;
  }
  if (queue.error) {
    return <section className="admin-moderation"><h2 className="title">Content Moderation Dashboard</h2><p role="alert" className="empty">{queue.error.message || "Unable to load reports."}</p><button type="button" onClick={() => queue.refetch()}>Try again</button></section>;
  }

  const reports = queue.data?.items || [];
  return (
    <section className="admin-moderation">
      {dialog}
      <h2 className="title">Content Moderation Dashboard</h2>
      {resolveReport.error && <p role="alert" className="empty">{resolveReport.error.message || "Unable to update report."}</p>}
      {reports.length === 0 ? <p className="empty">No flagged items at the moment.</p> : (
        <div className="table-responsive">
          <table className="mod-table" data-testid="moderation-queue">
            <thead><tr><th>Material</th><th>Reason</th><th>Details</th><th>Reporter</th><th>Reported</th><th>Actions</th></tr></thead>
            <tbody>{reports.map((report) => (
              <tr key={report.id}>
                <td>{report.materialTitle || report.materialId}</td>
                <td>{report.reason}</td>
                <td>{report.description || "—"}</td>
                <td>{report.reporterAddress || "—"}</td>
                <td>{report.createdAt ? new Date(report.createdAt).toLocaleDateString() : "—"}</td>
                <td className="action-cell">
                  <button type="button" disabled={resolveReport.isPending} onClick={() => resolve(report.id, "delist")}>Delist</button>{" "}
                  <button type="button" disabled={resolveReport.isPending} onClick={() => resolve(report.id, "dismiss")}>Dismiss</button>
                </td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default withAdminGuard(ModerationDashboard);
