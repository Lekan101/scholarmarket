"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "next/navigation";
import Link from "next/link";
import { collectionService } from "@/services/collectionService";
import CollectionTotal from "@/components/collections/CollectionTotal";
import ShareCollectionButton from "@/components/collections/ShareCollectionButton";
import { useWallet } from "@/hooks/useWallet";

export default function CollectionDetailPage() {
  const { id } = useParams();
  const { address, isConnected } = useWallet();
  const client = useQueryClient();
  const queryKey = ["collection", id, isConnected ? address : "guest"];
  const { data: collection, isPending, error, refetch } = useQuery({ queryKey, queryFn: () => collectionService.detail(id), enabled: !!id });
  const update = useMutation({
    mutationFn: (body) => collectionService.update(collection._id, body),
    onMutate: async (body) => {
      await client.cancelQueries({ queryKey });
      const previous = client.getQueryData(queryKey);
      client.setQueryData(queryKey, (item) => ({ ...item, ...(body.visibility ? { visibility: body.visibility } : {}),
        ...(body.action === "remove" ? { materialIds: item.materialIds.filter((value) => value !== body.materialId), materials: item.materials.filter((value) => String(value._id) !== body.materialId) } : {}),
      }));
      return { previous };
    },
    onError: (_err, _body, context) => client.setQueryData(queryKey, context.previous),
    onSuccess: (data) => client.setQueryData(queryKey, data),
    onSettled: () => client.invalidateQueries({ queryKey: ["collections"] }),
  });
  return <main id="main" className="container mx-auto max-w-4xl px-4 py-8">
    <Link href="/collections" className="text-blue-700 underline">Back to collections</Link>
    {isPending ? <p role="status" className="mt-8">Loading collection…</p>
      : error ? <div role="alert" className="mt-8"><h1 className="text-2xl font-bold">Collection unavailable</h1><p>This collection may be private or no longer available.</p><button onClick={() => refetch()} className="underline">Retry</button></div>
      : <>
        <div className="my-8 space-y-4"><h1 className="text-4xl font-bold">{collection.title}</h1><p>{collection.description}</p>
          <p>{collection.visibility === "public" ? "Public study list" : "Private study list"}</p>
          <CollectionTotal materials={collection.materials} />
          <p className="text-sm text-gray-500">Current catalog prices. Unavailable resources are excluded from the total.</p>
          {collection.isOwner && <>
            <ShareCollectionButton collection={collection} pending={update.isPending} onPublish={() => update.mutateAsync({ visibility: "public" })} />
            {collection.visibility === "public" && <button disabled={update.isPending} onClick={() => update.mutate({ visibility: "private" })} className="rounded border px-4 py-2">Make private</button>}
          </>}
          {update.error && <p role="alert" className="text-red-700">Could not update collection. Please try again.</p>}
        </div>
        <h2 className="mb-6 text-2xl font-bold">Included resources ({collection.materialIds?.length || 0})</h2>
        {!collection.materials?.length ? <p>No available resources yet. <Link href="/marketplace" className="underline">Browse marketplace</Link></p>
          : <div className="space-y-4">{collection.materials.map((material) => <article key={material._id} className="flex flex-wrap items-center justify-between gap-4 rounded-xl border p-6">
            <div><h3 className="text-xl font-semibold"><Link href={`/marketplace/${material._id}`} className="hover:underline">{material.title || "Untitled material"}</Link></h3><p className="line-clamp-2 text-gray-500">{material.description}</p><CollectionTotal materials={[material]} /></div>
            {collection.isOwner && <button disabled={update.isPending} onClick={() => update.mutate({ action: "remove", materialId: String(material._id) })} aria-label={`Remove ${material.title} from collection`} className="rounded border px-4 py-2">Remove</button>}
          </article>)}</div>}
      </>}
  </main>;
}
