"use client";

import { motion } from "framer-motion";
import { FaCheckCircle, FaExclamationTriangle, FaExternalLinkAlt, FaRedoAlt } from "react-icons/fa";

const toneClasses = {
  success: "border-emerald-200 bg-emerald-50",
  warning: "border-amber-200 bg-amber-50",
  danger: "border-rose-200 bg-rose-50",
  info: "border-blue-200 bg-blue-50",
  neutral: "border-slate-200 bg-white",
};

export default function TransactionToast({ toast, onDismiss, onRetry }) {
  const Icon = toast.tone === "success"
    ? FaCheckCircle
    : toast.tone === "danger" || toast.tone === "warning"
      ? FaExclamationTriangle
      : null;

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 30 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: 80 }}
      className={`pointer-events-auto w-full rounded-2xl border p-4 shadow-xl ${toneClasses[toast.tone] || toneClasses.neutral}`}
      role="status"
    >
      <div className="flex items-start gap-3">
        {Icon ? <Icon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" /> : <span className="mt-1 h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-blue-500 border-t-transparent" />}
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-slate-900">{toast.title}</p>
          {toast.message ? <p className="mt-1 text-sm text-slate-600">{toast.message}</p> : null}
          {toast.txHash ? <p className="mt-2 break-all font-mono text-xs text-slate-500">{toast.txHash}</p> : null}
          <div className="mt-3 flex flex-wrap gap-2">
            {toast.explorerHref ? (
              <a href={toast.explorerHref} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg bg-blue-100 px-2.5 py-1 text-xs font-medium text-blue-700">
                View on StellarExpert <FaExternalLinkAlt className="h-3 w-3" />
              </a>
            ) : null}
            {toast.retryable ? (
              <button type="button" onClick={() => onRetry?.(toast)} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700">
                <FaRedoAlt /> Retry
              </button>
            ) : null}
            <button type="button" onClick={() => onDismiss(toast.id)} className="ml-auto text-xs text-slate-500">Dismiss</button>
          </div>
        </div>
      </div>
    </motion.div>
  );
}
