"use client";

import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/lib/api/apiClient";

export function useFeatureFlag(key, walletAddress) {
  const query = useQuery({
    queryKey: ["flags", walletAddress || ""],
    queryFn: () => apiClient(`/api/flags?walletAddress=${encodeURIComponent(walletAddress || "")}`),
    staleTime: 60_000,
    select: ({ flags = [] }) => flags,
  });
  return Boolean(query.data?.find((flag) => flag.key === key)?.enabled);
}
