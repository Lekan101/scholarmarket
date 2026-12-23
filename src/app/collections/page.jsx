"use client";

import { useState } from "react";
import Link from "next/link";
import Modal from "@/components/Modal";
import CollectionForm from "@/components/collections/CollectionForm";
import CollectionTotal from "@/components/collections/CollectionTotal";
import { useCollections } from "@/hooks/api/useCollections";
import { useWallet } from "@/hooks/useWallet";

export default function CollectionsPage() {
  const { isConnected, connect } = useWallet();
  const { collections, isPending, error, refetch, create } = useCollections();
  const [creating, setCreating] = useState(false);
  return <main id="main" className="container mx-auto px-4 py-8">
    <Link href="/marketplace" className="text-blue-700 underline">Browse marketplace</Link>
    <div className="my-8 flex flex-wrap items-center justify-between gap-4">
      <div><h1 className="text-3xl font-bold">My study collections</h1><p className="mt-2 text-gray-600 dark:text-gray-400">Save materials into named study lists and share them with your study group.</p></div>
      {isConnected && <button onClick={() => setCreating(true)} className="rounded bg-blue-600 px-4 py-2 text-white">New collection</button>}
    </div>
    {!isConnected ? <button onClick={connect} className="rounded bg-blue-600 px-4 py-2 text-white">Connect wallet to view collections</button>
      : isPending ? <p role="status">Loading collections…</p>
      : error ? <div role="alert">Could not load collections. <button onClick={() => refetch()} className="underline">Retry</button></div>
      : collections.length === 0 ? <p>No collections yet. Create a study list or save a material from the marketplace.</p>
      : <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">{collections.map((collection) => <Link key={collection._id} href={`/collections/${collection._id}`} className="space-y-3 rounded-xl border border-gray-200 bg-white p-6 transition hover:border-blue-500 dark:border-gray-700 dark:bg-gray-900">
        <h2 className="text-xl font-bold">{collection.title}</h2>
        <p>{collection.description}</p>
        <p className="text-sm text-gray-500">{collection.materialIds?.length || 0} resources · {collection.visibility === "public" ? "Public" : "Private"}</p>
        <CollectionTotal materials={collection.materials} />
      </Link>)}</div>}
    {creating && <Modal isOpen onClose={() => setCreating(false)} title="New collection"><CollectionForm pending={create.isPending} onCreate={async (values) => { await create.mutateAsync(values); setCreating(false); }} /></Modal>}
  </main>;
}
