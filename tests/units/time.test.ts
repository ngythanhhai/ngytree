import { describe, expect, it } from "vitest";
import { clockTime, duration, relativeTime } from "@/shared/lib/time";

describe("time helpers", () => {
  it("gives short ages", () => {
    const now = Date.UTC(2026, 11, 10, 12, 0, 0);
    expect(relativeTime(now - 30_000, now)).toBe("now");
    expect(relativeTime(now - 5 * 60_000, now)).toBe("5m");
    expect(relativeTime(now - 3 * 3_600_000, now)).toBe("3h");
    expect(relativeTime(now - 2 * 86_400_000, now)).toBe("2d");
  });

  it("returns nothing for missing or bad times", () => {
    expect(clockTime(undefined)).toBe("");
    expect(clockTime("not a date")).toBe("");
    expect(clockTime("2026-12-10T01:00:00Z")).toMatch(/^\d{2}:\d{2}$/);
  });
});

describe("duration", () => {
  it("gives short lengths of time", () => {
    expect(duration(20_000)).toBe("<1m");
    expect(duration(4 * 60_000 + 59_000)).toBe("4m");
    expect(duration(65 * 60_000)).toBe("1h 5m");
    expect(duration(120 * 60_000)).toBe("2h");
    expect(duration(-5)).toBe("<1m");
  });
});
