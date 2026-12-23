import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import EducatorActivitySummary from "../EducatorActivitySummary";

vi.mock("@/hooks/useEarningsData", () => ({
  default: vi.fn(() => ({
    data: { uploadCount: 4, learnerInterest: 9, materialActivity: 27, totalRevenue: 12.5, hasActivity: true },
    isLoading: false,
    error: null,
  })),
}));

describe("EducatorActivitySummary", () => {
  it("renders stats returned by creator analytics", () => {
    render(<EducatorActivitySummary />);
    expect(screen.getByText("4")).toBeInTheDocument();
    expect(screen.getByText("9")).toBeInTheDocument();
    expect(screen.getByText("27")).toBeInTheDocument();
    expect(screen.getByText("$12.50")).toBeInTheDocument();
  });
});
