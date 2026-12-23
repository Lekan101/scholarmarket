"use client";

import { useId, useState } from "react";

export default function CollectionForm({ onCreate, pending }) {
  const id = useId();
  const [title, setTitle] = useState("");
  const [visibility, setVisibility] = useState("private");
  const [shareSlug, setShareSlug] = useState("");
  const [error, setError] = useState("");
  return (
    <form className="space-y-3" onSubmit={async (event) => {
      event.preventDefault();
      setError("");
      try { await onCreate({ title: title.trim(), visibility, materialIds: [], ...(shareSlug.trim() ? { shareSlug: shareSlug.trim() } : {}) }); setTitle(""); setShareSlug(""); }
      catch (err) { setError(err.message || "Unable to create collection."); }
    }}>
      <label className="block font-medium" htmlFor={`${id}-title`}>Collection name</label>
      <input id={`${id}-title`} required maxLength={120} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Calculus Finals Prep" className="w-full rounded border p-2" />
      <label className="block font-medium" htmlFor={`${id}-visibility`}>Visibility</label>
      <select id={`${id}-visibility`} value={visibility} onChange={(event) => setVisibility(event.target.value)} className="w-full rounded border p-2">
        <option value="private">Private — only you</option><option value="public">Public — anyone with the link</option>
      </select>
      <label className="block font-medium" htmlFor={`${id}-slug`}>Custom URL name (optional)</label>
      <input id={`${id}-slug`} value={shareSlug} onChange={(event) => setShareSlug(event.target.value.toLowerCase())} minLength={3} maxLength={80} pattern="[a-z][a-z0-9]*(-[a-z0-9]+)*" placeholder="calculus-finals" className="w-full rounded border p-2" />
      <p className="text-sm text-gray-500">Letters, numbers and hyphens. Public link: /collections/{shareSlug || "your-list"}</p>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <button type="submit" disabled={pending || !title.trim()} className="rounded bg-blue-600 px-4 py-2 text-white disabled:opacity-50">{pending ? "Creating…" : "Create collection"}</button>
    </form>
  );
}
