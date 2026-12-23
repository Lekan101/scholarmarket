"use client";

import { useState, useCallback, useEffect, useRef } from "react";

const STORAGE_KEY = "scholarmarket_notifications";
const WELCOME_DISMISSED_KEY = "scholarmarket_welcome_dismissed";

const WELCOME = {
  id: "welcome-1",
  type: "info",
  title: "Welcome to ScholarMarket",
  message: "Explore the marketplace and discover academic materials.",
  read: false,
  createdAt: new Date(0).toISOString(),
};

function loadFromStorage() {
  try {
    if (typeof window === "undefined") return null;
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveToStorage(notifications) {
  try {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(notifications));
  } catch {
    // Silently fail if storage is unavailable
  }
}

function isWelcomeDismissed() {
  try {
    return typeof window !== "undefined" && window.localStorage.getItem(WELCOME_DISMISSED_KEY) === "true";
  } catch {
    return false;
  }
}

/**
 * Manages in-app notifications with localStorage persistence.
 *
 * Provides methods to add, mark as read, and clear notifications, as well as
 * a derived count of unread notifications.
 *
 * @returns {{
 *   notifications: Array<{ id: string, type: string, title: string, message: string, read: boolean, createdAt: string }>,
 *   unreadCount: number,
 *   addNotification: (options: { type?: string, title: string, message: string }) => void,
 *   markRead: (id: string) => void,
 *   markAllRead: () => void,
 *   clearAll: () => void
 * }} The notification state and action methods.
 */
export function useNotifications() {
  // Keep the first render deterministic for SSR and hydration. Browser storage
  // is read only after mount.
  const [notifications, setNotifications] = useState([]);
  const isInitialized = useRef(false);

  useEffect(() => {
    const stored = loadFromStorage();
    if (Array.isArray(stored)) {
      setNotifications(stored);
    } else if (!isWelcomeDismissed()) {
      setNotifications([WELCOME]);
    }
    isInitialized.current = true;
  }, []);

  // Sync back to storage only after initial mount initialization has occurred
  useEffect(() => {
    if (isInitialized.current) {
      saveToStorage(notifications);
    }
  }, [notifications]);

  // Subscribe to Server-Sent Events (/api/stream) with polling fallback
  useEffect(() => {
    if (typeof window === "undefined") return undefined;

    const handleIncoming = (type, payload = {}) => {
      const titleMap = {
        purchase_confirmed: "Purchase Confirmed",
        refund_processed: "Refund Processed",
        review_received: "New Review Received",
        revision_published: "Material Revision Published",
      };
      const newNotif = {
        id: payload.id || `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: type || "info",
        title: payload.title || titleMap[type] || "Notification",
        message: payload.message || "Your account has a new update.",
        read: false,
        createdAt: payload.createdAt || new Date().toISOString(),
      };
      setNotifications((prev) => {
        if (prev.some((n) => n.id === newNotif.id)) return prev;
        return [newNotif, ...prev];
      });
    };

    if (typeof window.EventSource === "function") {
      const es = new window.EventSource("/api/stream");
      for (const evtType of [
        "purchase_confirmed",
        "refund_processed",
        "review_received",
        "revision_published",
      ]) {
        es.addEventListener(evtType, (event) => {
          try {
            const parsed = JSON.parse(event.data || "{}");
            handleIncoming(evtType, parsed.payload || parsed);
          } catch {
            // Ignore malformed SSE payloads.
          }
        });
      }
      return () => {
        es.close();
      };
    }

    if (typeof fetch !== "function") return undefined;
    const pollTimer = setInterval(async () => {
      try {
        const res = await fetch("/api/profile/notifications", { credentials: "same-origin" });
        if (!res.ok) return;
        const json = await res.json();
        const items = Array.isArray(json?.notifications) ? json.notifications : [];
        for (const item of items) {
          handleIncoming(item.type, item);
        }
      } catch {
        // Ignore transient polling failures.
      }
    }, 30_000);

    return () => clearInterval(pollTimer);
  }, []);

  const addNotification = useCallback(({ type = "info", title, message }) => {
    const newNotif = {
      id: `notif-${Date.now()}`,
      type,
      title,
      message,
      read: false,
      createdAt: new Date().toISOString(),
    };
    setNotifications((prev) => [newNotif, ...prev]);
  }, []);

  const markRead = useCallback((id) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, read: true } : n)),
    );
  }, []);

  const markAllRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  }, []);

  const clearAll = useCallback(() => {
    saveToStorage([]);
    try {
      window.localStorage.setItem(WELCOME_DISMISSED_KEY, "true");
    } catch {
      // Silently fail if storage is unavailable
    }
    setNotifications([]);
  }, []);

  const unreadCount = notifications.filter((n) => !n.read).length;

  return {
    notifications,
    unreadCount,
    addNotification,
    markRead,
    markAllRead,
    clearAll,
  };
}
