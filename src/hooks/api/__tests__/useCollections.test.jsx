import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useCollections } from "../useCollections";

const mocks = vi.hoisted(() => ({ list: vi.fn(), update: vi.fn(), create: vi.fn(), wallet: { address: "GA", isConnected: true } }));
vi.mock("@/hooks/useWallet", () => ({ useWallet: () => mocks.wallet }));
vi.mock("@/services/collectionService", () => ({ collectionService: mocks }));
const collection = { _id: "c1", title: "Finals", materialIds: [], materials: [], visibility: "private" };
let client;
function wrapper({ children }) { return <QueryClientProvider client={client}>{children}</QueryClientProvider>; }
beforeEach(() => {
  vi.clearAllMocks();
  mocks.wallet.address = "GA";
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  mocks.list.mockResolvedValue([collection]);
});
describe("collection state", () => {
  it("adds membership optimistically and rolls back rejected writes across consumers", async () => {
    let reject;
    mocks.update.mockReturnValue(new Promise((_resolve, fail) => { reject = fail; }));
    const first = renderHook(() => useCollections(), { wrapper });
    const second = renderHook(() => useCollections(), { wrapper });
    await waitFor(() => expect(first.result.current.collections).toHaveLength(1));
    act(() => first.result.current.update.mutate({ id: "c1", materialId: "m1", action: "add", material: { price: 2 } }));
    await waitFor(() => expect(second.result.current.collections[0].materialIds).toEqual(["m1"]));
    act(() => reject(new Error("Offline")));
    await waitFor(() => expect(first.result.current.update.error).toBeTruthy());
    await waitFor(() => expect(second.result.current.collections[0].materialIds).toEqual([]));
  });
  it("creates a named collection and syncs the grid immediately", async () => {
    mocks.create.mockResolvedValue({ ...collection, _id: "c2", title: "Rust" });
    const { result } = renderHook(() => useCollections(), { wrapper });
    await waitFor(() => expect(result.current.collections).toHaveLength(1));
    await act(async () => { await result.current.create.mutateAsync({ title: "Rust", visibility: "private", materialIds: [] }); });
    expect(client.getQueryData(["collections", "GA"]).map((item) => item.title)).toEqual(["Rust", "Finals"]);
    await waitFor(() => expect(result.current.collections.map((item) => item.title)).toEqual(["Rust", "Finals"]));
  });
  it("isolates cached lists when wallets change", async () => {
    const { result, rerender } = renderHook(() => useCollections(), { wrapper });
    await waitFor(() => expect(result.current.collections).toHaveLength(1));
    mocks.wallet.address = "GB";
    mocks.list.mockReturnValue(new Promise(() => {}));
    rerender();
    expect(result.current.collections).toEqual([]);
  });
});
