import { create } from "zustand";
import { closeDocument } from "@/features/editor";
import { useDocs, useSelection } from "@/entities/file";

interface PendingClose {
  root: string;
  path: string;
}

/** A file tab waiting for the user to confirm dropping its unsaved edits. */
export const usePendingClose = create<{ pending: PendingClose | null }>(() => ({ pending: null }));

/** Closes a file tab now, discarding unsaved edits. */
export function closeFileNow(root: string, path: string) {
  useSelection.getState().close(root, path);
  closeDocument(path);
}

/** Closes a file tab, asking first when it has unsaved edits. */
export function requestCloseFile(root: string, path: string) {
  if (useDocs.getState().docs[path]?.dirty) usePendingClose.setState({ pending: { root, path } });
  else closeFileNow(root, path);
}
