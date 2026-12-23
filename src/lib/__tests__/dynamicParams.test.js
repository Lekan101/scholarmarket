import { describe, expect, it } from "vitest";
import { getDynamicSegment } from "../dynamicParams";

describe("getDynamicSegment", () => {
  it("returns a trimmed segment and guards missing params", () => {
    expect(getDynamicSegment({ id: " material-1 " }, "id")).toBe("material-1");
    expect(getDynamicSegment(undefined, "id")).toBeNull();
    expect(getDynamicSegment({}, "id")).toBeNull();
  });
});
