"use client";

import { useState } from "react";

export default function ShareCollectionButton({ collection, onPublish, pending }) {
  const [message, setMessage] = useState("");
  const [url, setUrl] = useState("");
  async function share() {
    setMessage("");
    try {
      if (collection.visibility !== "public") await onPublish();
      const link = `${window.location.origin}/collections/${collection.shareSlug || collection._id}`;
      setUrl(link);
      try { await navigator.clipboard.writeText(link); setMessage("Public link copied."); }
      catch { setMessage("Copy the public link below."); }
    } catch { setMessage("Could not publish this collection. Please try again."); }
  }
  return <div className="space-y-2">
    <button type="button" disabled={pending} onClick={share} className="rounded bg-blue-600 px-4 py-2 text-white disabled:opacity-50">{collection.visibility === "public" ? "Share List" : "Make public & share list"}</button>
    {message && <p role="status">{message}</p>}
    {url && collection.visibility === "public" && <input aria-label="Public collection URL" readOnly value={url} onFocus={(event) => event.target.select()} className="w-full rounded border p-2" />}
  </div>;
}
