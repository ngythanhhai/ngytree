import { create } from "zustand";
import { persist } from "zustand/middleware";

interface LayoutState {
  /** The file sidebar on the left. */
  left: boolean;
  /** The sessions and chat sidebar on the right. */
  right: boolean;
  toggle: (side: "left" | "right") => void;
}

/** Which sidebars are shown. Remembered between runs. */
export const useLayout = create<LayoutState>()(
  persist(
    (set) => ({
      left: true,
      right: true,
      toggle: (side) => set((s) => ({ [side]: !s[side] })),
    }),
    { name: "ngytree.layout", version: 1, partialize: ({ left, right }) => ({ left, right }) },
  ),
);
