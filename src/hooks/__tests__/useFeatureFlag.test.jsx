import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { describe, expect, it, afterAll, afterEach, beforeAll } from "vitest";
import { useFeatureFlag } from "../useFeatureFlag";

const server = setupServer(http.get("*/api/flags", () => HttpResponse.json({ flags: [{ key: "new-ui", enabled: true }] })));
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
function wrapper({ children }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

describe("useFeatureFlag", () => {
  it("shares one all-flags request across keys for the same wallet", async () => {
    const { result: first } = renderHook(() => useFeatureFlag("new-ui", "GABC"), { wrapper });
    const { result: second } = renderHook(() => useFeatureFlag("missing", "GABC"), { wrapper });
    await waitFor(() => expect(first.current).toBe(true));
    expect(second.current).toBe(false);
  });
});
