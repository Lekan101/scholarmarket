import { render, screen, fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import MaterialListRow from "@/components/materials/MaterialListRow";

vi.mock("@/components/materials/SaveMaterialButton", () => ({
  default: () => <button type="button">Save</button>,
}));

vi.mock("@/components/HighlightedText", () => ({
  default: ({ text }) => <span>{text}</span>,
}));

describe("MaterialListRow (#253)", () => {
  it("renders title, creator, subject, rating, price, and save/cart actions", () => {
    const addToCart = vi.fn();
    render(
      <MaterialListRow
        material={{
          _id: "m1",
          title: "Stellar Smart Contracts 101",
          author: "Prof. Ada",
          subject: "Blockchain",
          price: 25,
          averageScore: 4.8,
          feedbackCount: 12,
        }}
        onAddToCart={addToCart}
      />,
    );

    expect(screen.getByText("Stellar Smart Contracts 101")).toBeInTheDocument();
    expect(screen.getByText("Prof. Ada")).toBeInTheDocument();
    expect(screen.getByText("Blockchain")).toBeInTheDocument();
    expect(screen.getByText("25")).toBeInTheDocument();
    expect(screen.getByText("Save")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Add to Cart/i }));
    expect(addToCart).toHaveBeenCalledTimes(1);
  });
});
