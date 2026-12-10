import { describe, expect, it } from "vitest";
import { slideDuration } from "@/shared/ui/motion";

describe("slideDuration", () => {
  it("grows with the distance, within bounds", () => {
    expect(slideDuration(0)).toBe(200);
    expect(slideDuration(320)).toBe(360);
    expect(slideDuration(-320)).toBe(360);
    expect(slideDuration(640)).toBe(520);
    expect(slideDuration(5000)).toBe(520);
  });
});
