import { closeDocument, renameDocuments } from "@/features/editor";
import type { EntryChanges } from "@/features/file-explorer";
import { isAtOrUnder, useDocs, useSelection } from "@/entities/file";

/**
 * Keeps open files in step with renames and deletes made in the file tree.
 * The editor's models move first, so a tab that follows the new path finds
 * its text, unsaved edits included, instead of reading the file again.
 */
export const entryChanges: EntryChanges = {
  async onRenamed(from, to) {
    await renameDocuments(from, to);
    useSelection.getState().renamed(from, to);
  },
  onDeleted(path) {
    for (const open of Object.keys(useDocs.getState().docs)) if (isAtOrUnder(open, path)) closeDocument(open);
    useSelection.getState().removed(path);
  },
};
