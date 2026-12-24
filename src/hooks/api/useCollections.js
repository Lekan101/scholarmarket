"use client";

import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useWallet } from "@/hooks/useWallet";
import { collectionService } from "@/services/collectionService";

export function useCollections() {
  const { address, isConnected } = useWallet();
  const client = useQueryClient();
  const queryKey = ["collections", address || "guest"];
  const query = useQuery({ queryKey, queryFn: collectionService.list, enabled: !!address && isConnected });
  const create = useMutation({
    mutationFn: collectionService.create,
    onSuccess: (collection) => client.setQueryData(queryKey, (items = []) => [collection, ...items]),
  });
  const mutationKey = ["collection-update", address || "guest"];
  const isUpdating = useIsMutating({ mutationKey }) > 0;
  const update = useMutation({
    mutationKey,
    // Serialize network writes for a user’s lists.
    scope: { id: `collections:${address}` },
    mutationFn: ({ id, materialId, action, visibility }) => collectionService.update(id, { materialId, action, visibility }),
    onMutate: async ({ id, materialId, action, material, visibility }) => {
      await client.cancelQueries({ queryKey });
      const previous = client.getQueryData(queryKey)?.find((item) => String(item._id) === id);
      client.setQueryData(queryKey, (items = []) => items.map((item) => {
        if (String(item._id) !== id) return item;
        const ids = item.materialIds || [];
        const materials = item.materials || [];
        return { ...item, ...(visibility ? { visibility } : {}),
          materialIds: !materialId ? ids : action === "add" ? [...new Set([...ids, materialId])] : ids.filter((value) => value !== materialId),
          materials: !materialId ? materials : action === "remove" ? materials.filter((value) => String(value._id) !== materialId) : material && !materials.some((value) => String(value._id) === materialId) ? [...materials, { ...material, _id: materialId }] : materials,
        };
      }));
      return { previous };
    },
    onError: (_error, { id }, context) => {
      if (context?.previous) client.setQueryData(queryKey, (items = []) => items.map((item) => String(item._id) === id ? context.previous : item));
    },
    onSettled: () => client.invalidateQueries({ queryKey }),
  });
  return { ...query, collections: query.data || [], create, update, isUpdating };
}
