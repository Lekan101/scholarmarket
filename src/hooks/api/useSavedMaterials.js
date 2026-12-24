"use client";

import { useMemo, useCallback } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query/queryKeys";
import { useWallet } from "@/hooks/useWallet";
import { savedMaterialService } from "@/services/savedMaterialService";

const STORAGE_PREFIX = "scholarmarket.savedMaterials.v1";

function getMaterialId(material) {
  if (typeof material === 'string') return material;
  return String(material?._id || material?.id || material?.materialId || "");
}

function getStorageKey(address) {
  return `${STORAGE_PREFIX}:${String(address).toLowerCase()}`;
}

function getLocalSavedIds(address) {
  if (!address || typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(getStorageKey(address));
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

/**
 * Manages the user's saved (bookmarked) materials list.
 *
 * Fetches saved materials from the backend with a localStorage fallback,
 * and provides a toggle function to save or unsave individual materials.
 *
 * @returns {{
 *   items: Array<object>,
 *   savedIds: Set<string>,
 *   isSaved: (materialOrId: string | object) => boolean,
 *   toggleSaved: (material: object) => void,
 *   toggleSavedAsync: (material: object) => Promise<object>,
 *   isToggling: boolean,
 *   pendingMaterialId: string | null,
 *   toggleError: Error | null
 * }} The saved materials state and mutation helpers.
 */
export function useSavedMaterials() {
  const { address, isConnected } = useWallet();
  const queryClient = useQueryClient();
  const savedQueryKey = queryKeys.materials.saved(address || "guest");

  // Fetch saved materials from backend (with localStorage fallback)
  const savedQuery = useQuery({
    queryKey: savedQueryKey,
    queryFn: async () => {
      let items = [];

      // Try backend first if connected
      if (isConnected && address) {
        try {
          const response = await savedMaterialService.getSavedMaterials();
          if (response?.items) {
            items = response.items.map((entry) => ({
              ...(entry.material || {}),
              id: entry.material?._id || entry.materialId,
              _id: entry.material?._id || entry.materialId,
              savedAt: entry.savedAt,
            }));
          }
        } catch {
          // Fallback to localStorage
          items = getLocalSavedIds(address);
        }
      } else if (address) {
        items = getLocalSavedIds(address);
      }

      return items;
    },
    enabled: !!address,
    // placeholderData (not initialData): an initial [] would be cached as
    // fresh for staleTime, so a full page load would skip the fetch entirely.
    placeholderData: [],
    staleTime: 30 * 1000,
  });

  const savedIds = useMemo(
    () => new Set((savedQuery.data || []).map((material) => getMaterialId(material))),
    [savedQuery.data]
  );

  const toggleMutation = useMutation({
    mutationFn: async ({ material, savedBefore }) => {
      if (!address) {
        throw new Error("Connect your wallet to save materials.");
      }

      const id = getMaterialId(material);
      if (!id) {
        throw new Error("Unable to identify this material.");
      }

      const isAlreadySaved = savedBefore;

      if (isAlreadySaved) await savedMaterialService.unsaveMaterial(id);
      else await savedMaterialService.saveMaterial(id);
      return { id, saved: !isAlreadySaved };
    },
    onMutate: async ({ material }) => {
      await queryClient.cancelQueries({ queryKey: savedQueryKey });
      const previous = queryClient.getQueryData(savedQueryKey);
      const id = getMaterialId(material);
      queryClient.setQueryData(savedQueryKey, (items = []) => items.some((item) => getMaterialId(item) === id)
        ? items.filter((item) => getMaterialId(item) !== id)
        : [...items, { ...material, _id: id }]);
      return { previous };
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: savedQueryKey });
    },
    onError: (err, _material, context) => {
      queryClient.setQueryData(savedQueryKey, context?.previous || []);
      console.error("Toggle saved material failed:", err);
    },
  });

  const isSaved = useCallback(
    (materialOrId) => {
      const id = typeof materialOrId === "string" ? materialOrId : getMaterialId(materialOrId);
      return savedIds.has(id);
    },
    [savedIds]
  );

  return {
    ...savedQuery,
    items: savedQuery.data || [],
    savedIds,
    isSaved,
    toggleSaved: (material) => toggleMutation.mutate({ material, savedBefore: savedIds.has(getMaterialId(material)) }),
    toggleSavedAsync: (material) => toggleMutation.mutateAsync({ material, savedBefore: savedIds.has(getMaterialId(material)) }),
    isToggling: toggleMutation.isPending,
    pendingMaterialId: toggleMutation.variables ? getMaterialId(toggleMutation.variables.material) : null,
    toggleError: toggleMutation.error,
  };
}
