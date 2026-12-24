"use client";

import { useEffect, useId } from "react";
import { createPortal } from "react-dom";
import useFocusTrap from "@/hooks/useFocusTrap";
import { useSwipeDismiss } from "@/hooks/useSwipeDismiss";

let locks = 0;
let previousOverflow;

export default function BottomSheet({ isOpen, onClose, title, ariaLabel, children, desktopDrawer = false, mobileDrawer = false, hideHeader = false, size = "md" }) {
  const ref = useFocusTrap(isOpen, onClose);
  const titleId = useId();
  const swipe = useSwipeDismiss(onClose, mobileDrawer ? "left" : "down");
  useEffect(() => {
    if (!isOpen) return;
    if (locks++ === 0) { previousOverflow = document.body.style.overflow; document.body.style.overflow = "hidden"; }
    return () => { if (--locks === 0) document.body.style.overflow = previousOverflow; };
  }, [isOpen]);
  if (!isOpen) return null;
  const desktopWidth = { md: "sm:max-w-md", lg: "sm:max-w-lg", xl: "sm:max-w-2xl", full: "sm:max-w-5xl" }[size] || "sm:max-w-md";
  const position = mobileDrawer
    ? "left-0 top-0 h-dvh w-[min(90vw,24rem)] rounded-r-2xl animate-mobile-drawer"
    : desktopDrawer
      ? "bottom-0 left-0 right-0 max-h-[90dvh] rounded-t-2xl sm:bottom-0 sm:left-auto sm:top-0 sm:h-dvh sm:max-h-none sm:w-full sm:max-w-md sm:rounded-none animate-bottom-sheet"
      : `bottom-0 left-0 right-0 max-h-[90dvh] rounded-t-2xl sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-[90%] ${desktopWidth} sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl animate-bottom-sheet`;
  return createPortal(<div className="fixed inset-0 z-[150] bg-black/50 backdrop-blur-sm" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section ref={ref} role="dialog" aria-modal="true" aria-labelledby={title && !hideHeader ? titleId : undefined} aria-label={hideHeader || !title ? ariaLabel || title : undefined} tabIndex={-1} className={`absolute flex min-w-0 flex-col overflow-hidden bg-white text-gray-900 shadow-2xl dark:bg-slate-900 dark:text-gray-100 ${position}`}>
      <div {...swipe} role="group" className={`flex min-h-12 shrink-0 items-center justify-center touch-none ${mobileDrawer ? "" : "sm:hidden"}`} aria-label={mobileDrawer ? "Swipe left to close navigation" : "Swipe down to close dialog"}>
        <span aria-hidden="true" className="h-1.5 w-12 rounded-full bg-gray-300" />
      </div>
      {!hideHeader && <div className="flex shrink-0 items-center justify-between gap-3 px-6 py-2">
        {title && <h2 id={titleId} className="min-w-0 break-words text-xl font-semibold">{title}</h2>}
        <button type="button" onClick={onClose} aria-label={mobileDrawer ? "Close navigation" : "Close modal"} className="ml-auto inline-flex min-h-12 min-w-12 items-center justify-center rounded-full text-2xl focus-visible:ring-2 focus-visible:ring-blue-600">×</button>
      </div>}
      <div className={hideHeader ? "flex min-h-0 flex-1 flex-col overflow-y-auto" : "min-h-0 overflow-y-auto overscroll-contain px-6 pb-6"}>{children}</div>
    </section>
  </div>, document.body);
}
