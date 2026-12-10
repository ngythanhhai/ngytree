import { closeDocument } from "@/features/editor";
import { useDocs, useSelection } from "@/entities/file";
import { useRepos, type Repo } from "@/entities/repo";
import { closeRepoSessions } from "@/entities/session";

/** Files of the repo at `root` that are open in the editor, unsaved or not. */
function openFilesOf(root: string): string[] {
  const tabs = useSelection.getState().byRoot[root]?.open ?? [];
  const docs = Object.values(useDocs.getState().docs)
    .filter((d) => d?.root === root)
    .map((d) => d!.path);
  return [...new Set([...tabs, ...docs])];
}

/** Closes a repo: its terminal sessions end and its file tabs close, unsaved edits included. */
export function closeRepo(repo: Repo): void {
  closeRepoSessions(repo.id);
  for (const path of openFilesOf(repo.path)) closeDocument(path);
  useSelection.getState().clear(repo.path);
  useRepos.getState().remove(repo.id);
}
