"use client";

import { useRef } from "react";

// Bind only to the handle so scrolling and form gestures keep their native behavior.
export function useSwipeDismiss(onDismiss, direction = "down") {
  const start = useRef(null);
  return {
    onTouchStart(event) {
      const touch = event.touches[0];
      start.current = touch ? { x: touch.clientX, y: touch.clientY } : null;
    },
    onTouchCancel() { start.current = null; },
    onTouchEnd(event) {
      const touch = event.changedTouches[0];
      if (!start.current || !touch) return;
      const dx = touch.clientX - start.current.x;
      const dy = touch.clientY - start.current.y;
      start.current = null;
      if (direction === "down" ? dy > 72 && dy > Math.abs(dx) : dx < -72 && -dx > Math.abs(dy)) onDismiss();
    },
  };
}
