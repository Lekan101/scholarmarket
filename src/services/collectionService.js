import { apiClient } from "@/lib/api/apiClient";

export const collectionService = {
  list: () => apiClient("/api/collections"),
  detail: (id) => apiClient(`/api/collections/${encodeURIComponent(id)}`),
  create: (body) => apiClient("/api/collections", { method: "POST", body }),
  update: (id, body) => apiClient(`/api/collections/${encodeURIComponent(id)}`, { method: "PATCH", body }),
};
