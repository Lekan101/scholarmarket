import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CollectionTotal, { collectionTotals } from "../CollectionTotal";
import ShareCollectionButton from "../ShareCollectionButton";
import AddToCollectionModal from "../AddToCollectionModal";

const mocks = vi.hoisted(() => ({ useCollections: vi.fn() }));
vi.mock("@/hooks/api/useCollections", () => ({ useCollections: mocks.useCollections }));
let create, update;
beforeEach(() => {
  create = { mutateAsync: vi.fn(async () => ({})), isPending: false };
  update = { mutate: vi.fn(), isPending: false };
  mocks.useCollections.mockReturnValue({ collections: [{ _id: "c1", title: "Finals", visibility: "private", materialIds: ["m1"] }], create, update });
});
describe("collection UI", () => {
  it("keeps prices in different currencies separate", () => {
    expect(collectionTotals([{ price: "1.25" }, { price: 2.5 }, { price: 3, currency: "USDC" }, { price: "bad" }, { price: -5 }])).toEqual({ XLM: 3.75, USDC: 3 });
    render(<CollectionTotal materials={[{ price: 0.1 }, { price: 0.2 }]} />);
    expect(screen.getByText("Total price: 0.3 XLM")).toBeInTheDocument();
  });
  it("renders membership and removes an existing material", () => {
    render(<AddToCollectionModal material={{ _id: "m1", title: "Math" }} onClose={vi.fn()} />);
    const checkbox = screen.getByRole("checkbox", { name: /Finals/ });
    expect(checkbox).toBeChecked();
    fireEvent.click(checkbox);
    expect(update.mutate).toHaveBeenCalledWith(expect.objectContaining({ id: "c1", materialId: "m1", action: "remove" }));
  });
  it("creates a named private collection containing the material", async () => {
    render(<AddToCollectionModal material={{ _id: "m2", title: "Rust" }} onClose={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Collection name"), { target: { value: "Rust study group" } });
    fireEvent.click(screen.getByRole("button", { name: "Create collection" }));
    await waitFor(() => expect(create.mutateAsync).toHaveBeenCalledWith({ title: "Rust study group", visibility: "private", materialIds: ["m2"] }));
  });
  it("publishes only after an explicit share action, then copies the public link", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    const publish = vi.fn(async () => {});
    render(<ShareCollectionButton collection={{ _id: "c1", visibility: "private" }} onPublish={publish} />);
    expect(publish).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Make public/ }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/collections/c1`));
    expect(publish).toHaveBeenCalledOnce();
  });
  it("does not copy a share URL when publishing fails", async () => {
    const writeText = vi.fn();
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    render(<ShareCollectionButton collection={{ _id: "c1", visibility: "private" }} onPublish={async () => { throw new Error("Offline"); }} />);
    fireEvent.click(screen.getByRole("button", { name: /Make public/ }));
    await screen.findByText(/Could not publish/);
    expect(writeText).not.toHaveBeenCalled();
  });
});
