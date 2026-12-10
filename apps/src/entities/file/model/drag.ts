import { create } from "zustand";

/** The terminal a file dragged out of the tree is over, so its view can show it takes the drop. */
export const useDragTerminal = create<{ id: number | null }>(() => ({ id: null }));
