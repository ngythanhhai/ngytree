import { useDocs } from "./documents";
import { isAtOrUnder } from "./paths";
import { useSelection } from "./selection";

/**
 * Files of the repo at `root` open in the editor: its tabs, and any document
 * opened from it whose tab is gone. Closing the repo closes all of them, so
 * the same list decides which unsaved files to warn about.
 */
export function openFilesOf(root: string): string[] {
  const tabs = useSelection.getState().byRoot[root]?.open ?? [];
  const docs = Object.values(useDocs.getState().docs)
    .filter((d) => d?.root === root)
    .map((d) => d!.path);
  return [...new Set([...tabs, ...docs])];
}

/** Open files with unsaved edits at `path` or inside the folder `path`. */
export function unsavedFilesUnder(path: string): string[] {
  return Object.values(useDocs.getState().docs)
    .filter((d) => d?.dirty && isAtOrUnder(d.path, path))
    .map((d) => d!.path);
}

/** The files of `openFilesOf(root)` with unsaved edits. */
export function unsavedFilesOf(root: string): string[] {
  const docs = useDocs.getState().docs;
  return openFilesOf(root).filter((path) => docs[path]?.dirty);
}
