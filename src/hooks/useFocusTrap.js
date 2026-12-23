import { useEffect, useRef } from "react";

const activeTraps = [];
const selector = 'button, a[href], area[href], input, select, textarea, iframe, audio[controls], video[controls], [tabindex], [contenteditable], summary';

function focusableElements(node) {
  return Array.from(node.querySelectorAll(selector)).filter((element) => {
    if (element.disabled || element.tabIndex < 0 || element.hidden || element.getAttribute("aria-hidden") === "true") return false;
    const style = window.getComputedStyle(element);
    return style.display !== "none" && style.visibility !== "hidden";
  });
}

/** Traps focus in the top dialog, including controls added after it opens. */
export default function useFocusTrap(isActive, onClose) {
  const modalRef = useRef(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);
  useEffect(() => {
    const node = modalRef.current;
    if (!isActive || !node) return;
    const trigger = document.activeElement;
    activeTraps.push(node);
    function handleKeyDown(event) {
      if (activeTraps.at(-1) !== node) return;
      if (event.key === "Escape") { event.preventDefault(); onCloseRef.current(); return; }
      if (event.key !== "Tab") return;
      const elements = focusableElements(node);
      const first = elements[0];
      const last = elements.at(-1);
      if (!first) { event.preventDefault(); node.focus(); return; }
      if (event.shiftKey && (document.activeElement === first || !node.contains(document.activeElement))) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !node.contains(document.activeElement))) {
        event.preventDefault(); first.focus();
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    (focusableElements(node)[0] || node).focus();
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      const wasTop = activeTraps.at(-1) === node;
      const index = activeTraps.indexOf(node);
      if (index >= 0) activeTraps.splice(index, 1);
      if (wasTop && trigger?.isConnected) trigger.focus();
    };
  }, [isActive]);
  return modalRef;
}
