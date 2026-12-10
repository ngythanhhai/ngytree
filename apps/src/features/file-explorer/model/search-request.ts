import { create } from "zustand";

/** "Search in files" was asked for (by its shortcut): the sidebar shows the search view and focuses its box. */
export const useSearchRequest = create<{ seq: number }>(() => ({ seq: 0 }));

export const requestSearch = () => useSearchRequest.setState((s) => ({ seq: s.seq + 1 }));
