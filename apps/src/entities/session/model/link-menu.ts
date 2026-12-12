import { create } from "zustand";

/** A link in a terminal that was Cmd/Ctrl-clicked: where, and in which session. */
export interface LinkMenuTarget {
  /** The session whose terminal shows the link. */
  id: number;
  uri: string;
  /** Where the click was, in window coordinates. */
  x: number;
  y: number;
}

interface LinkMenuState {
  menu: LinkMenuTarget | null;
  show: (menu: LinkMenuTarget) => void;
  close: () => void;
}

/** The choice offered for a clicked link: open it in the browser, or copy it. */
export const useLinkMenu = create<LinkMenuState>((set) => ({
  menu: null,
  show: (menu) => set({ menu }),
  close: () => set((s) => (s.menu ? { menu: null } : s)),
}));
