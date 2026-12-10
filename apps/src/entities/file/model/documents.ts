import { create } from "zustand";

export type DocStatus = "loading" | "ready" | "binary" | "too_large" | "error";

/** What the UI knows about an open file. The text itself lives in the editor. */
export interface DocMeta {
  path: string;
  root: string;
  status: DocStatus;
  error?: string;
  size?: number;
  encoding?: string;
  bom?: boolean;
  detected?: boolean;
  /** Bytes were invalid for the encoding: the editor is read-only. */
  lossy?: boolean;
  dirty: boolean;
  /** The file changed on disk while it had unsaved edits: the user picks which copy wins. */
  changedOnDisk?: boolean;
  eol?: "LF" | "CRLF";
  language?: string;
  line: number;
  column: number;
}

interface DocsState {
  docs: Record<string, DocMeta | undefined>;
  patch: (path: string, change: Partial<DocMeta> & Pick<DocMeta, "root">) => void;
  drop: (path: string) => void;
}

export const useDocs = create<DocsState>((set) => ({
  docs: {},
  patch: (path, change) =>
    set((s) => {
      const prev = s.docs[path] ?? { path, status: "loading" as const, dirty: false, line: 1, column: 1 };
      return { docs: { ...s.docs, [path]: { ...prev, ...change, path } } };
    }),
  drop: (path) =>
    set((s) => {
      const { [path]: _gone, ...rest } = s.docs;
      return { docs: rest };
    }),
}));
