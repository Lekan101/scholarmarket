"use client";

import { createPortal } from "react-dom";
import Link from "next/link";
import Modal from "@/components/Modal";
import CollectionForm from "./CollectionForm";
import { useCollections } from "@/hooks/api/useCollections";

export default function AddToCollectionModal({ material, onClose }) {
  const { collections, isPending, error, refetch, create, update, isUpdating } = useCollections();
  const materialId = String(material._id || material.id || material.materialId);
  return createPortal(
    <Modal isOpen onClose={onClose} title="Add to Collection">
      <div className="max-h-[70vh] overflow-y-auto space-y-5">
        <p>Organize {material.title || "this material"} into your study lists.</p>
        {isPending && <p role="status">Loading collections…</p>}
        {error && <div role="alert">Could not load collections. <button onClick={() => refetch()} className="underline">Retry</button></div>}
        {!isPending && !error && <>
          <div className="space-y-2" aria-label="Your collections">
            {!collections.length && <p>Create your first study list below.</p>}
            {collections.map((collection) => {
              const included = collection.materialIds?.includes(materialId) || false;
              return <label key={collection._id} className="flex items-center gap-3 rounded border p-3">
                <input type="checkbox" checked={included} disabled={isUpdating || update.isPending} onChange={() => update.mutate({ id: String(collection._id), materialId, material, action: included ? "remove" : "add" })} />
                <span>{collection.title} <span className="text-sm text-gray-500">({collection.visibility === "public" ? "Public" : "Private"})</span></span>
              </label>;
            })}
          </div>
          {update.error && <p role="alert" className="text-red-700">Could not update collection. Please try again.</p>}
          <div className="border-t pt-4"><h3 className="mb-3 font-semibold">Create a new collection</h3>
            <CollectionForm pending={create.isPending} onCreate={(values) => create.mutateAsync({ ...values, materialIds: [materialId] })} />
          </div>
        </>}
        <Link className="inline-block text-blue-700 underline" href="/collections">View all collections</Link>
        <button type="button" onClick={onClose} className="ml-4 rounded border px-4 py-2">Done</button>
      </div>
    </Modal>, document.body
  );
}
