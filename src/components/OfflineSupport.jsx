"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

export function OfflineStatusBanner() {
  const [isOnline, setIsOnline] = useState(true);

  useEffect(() => {
    const updateStatus = () => setIsOnline(navigator.onLine);
    updateStatus();
    window.addEventListener("online", updateStatus);
    window.addEventListener("offline", updateStatus);
    return () => {
      window.removeEventListener("online", updateStatus);
      window.removeEventListener("offline", updateStatus);
    };
  }, []);

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-0 top-0 z-[150] bg-amber-900 px-4 py-2 text-center text-sm font-semibold text-white"
    >
      You are offline.{" "}
      <Link href="/dashboard/offline" className="underline underline-offset-2">
        Open your offline library
      </Link>
      .
    </div>
  );
}

export function ServiceWorkerRegistration() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;

    navigator.serviceWorker.register("/sw.js").catch((error) => {
      console.error("Unable to register the offline service worker:", error);
    });
  }, []);

  return null;
}
