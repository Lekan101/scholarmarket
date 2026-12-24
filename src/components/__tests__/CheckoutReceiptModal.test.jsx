import { fireEvent, render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import CheckoutReceiptModal from "../../../components/modals/CheckoutReceiptModal";

describe("checkout receipt sheets", () => {
  it("renders an accessible successful receipt and closes with Escape", () => {
    const close = vi.fn();
    render(<CheckoutReceiptModal isOpen status="success" itemName="Calculus" onClose={close} onDownload={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "Purchase confirmed" })).toBeInTheDocument();
    expect(screen.getByText("Calculus")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(close).toHaveBeenCalledOnce();
  });
  it("keeps an in-flight checkout visible when the user tries to dismiss", () => {
    const close = vi.fn();
    render(<CheckoutReceiptModal isOpen status="confirming" onClose={close} />);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(close).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Close checkout receipt" })).toBeNull();
  });
});
