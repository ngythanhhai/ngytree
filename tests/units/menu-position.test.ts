import { describe, expect, it } from "vitest";
import { menuPosition } from "@/features/terminal/model/menu-position";

const size = { width: 200, height: 80 };
const win = { width: 1000, height: 700 };

describe("menuPosition", () => {
  it("goes just under the pointer", () => {
    expect(menuPosition(100, 100, size, win)).toEqual({ left: 100, top: 114 });
  });

  it("moves left to stay inside the window", () => {
    expect(menuPosition(950, 100, size, win)).toEqual({ left: 792, top: 114 });
  });

  it("goes above the pointer when it does not fit below", () => {
    expect(menuPosition(100, 650, size, win)).toEqual({ left: 100, top: 560 });
  });

  it("stays inside a window smaller than the menu", () => {
    expect(menuPosition(5, 5, size, { width: 150, height: 60 })).toEqual({ left: 8, top: 8 });
  });
});
