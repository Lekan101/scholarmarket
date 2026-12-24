import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { beforeEach, describe, it, expect, vi } from "vitest";
import CartDrawer from "../CartDrawer";

const mocks = vi.hoisted(() => ({ cart: {}, wallet: {} }));
vi.mock("@/hooks/useCart", () => ({ useCart: () => mocks.cart }));
vi.mock("@/hooks/useWallet", () => ({ useWallet: () => mocks.wallet }));
vi.mock("@/components/CheckoutInvoice", () => ({ default: () => <div>Checkout invoice</div> }));
vi.mock("next/image", () => ({ default: ({ alt }) => <span>{alt}</span> }));
beforeEach(() => {
  mocks.cart = { isCartOpen: true, cartItems: [], setIsCartOpen: vi.fn(), removeFromCart: vi.fn(), totals: { subtotal: 2, total: 2 }, checkout: vi.fn(async () => {}) };
  mocks.wallet = { isConnected: true, connect: vi.fn() };
});
describe("CartDrawer", () => {
  it("renders an accessible sheet with an empty state", () => {
    render(<CartDrawer />);
    expect(screen.getByRole("dialog", { name: "Your Learning Drawer" })).toBeInTheDocument();
    expect(screen.getByText("Your cart is empty")).toBeInTheDocument();
  });
  it("renders nothing when closed", () => {
    mocks.cart.isCartOpen = false;
    render(<CartDrawer />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("closes on Escape and restores page scrolling", () => {
    const { unmount } = render(<CartDrawer />);
    expect(document.body.style.overflow).toBe("hidden");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(mocks.cart.setIsCartOpen).toHaveBeenCalledWith(false);
    unmount();
    expect(document.body.style.overflow).not.toBe("hidden");
  });
  it("removes the selected material", () => {
    mocks.cart.cartItems = [{ _id: "m1", title: "Math", price: 2 }];
    render(<CartDrawer />);
    fireEvent.click(screen.getByTitle("Remove item"));
    expect(mocks.cart.removeFromCart).toHaveBeenCalledWith("m1");
  });
  it("connects the wallet before checkout", async () => {
    mocks.wallet.isConnected = false;
    mocks.cart.cartItems = [{ _id: "m1", title: "Math", price: 2 }];
    render(<CartDrawer />);
    fireEvent.click(screen.getByRole("button", { name: /Connect/i }));
    await waitFor(() => expect(mocks.wallet.connect).toHaveBeenCalledOnce());
    expect(mocks.cart.checkout).not.toHaveBeenCalled();
  });
});
