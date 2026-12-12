import { filesAmong, useSelection } from "@/entities/file";
import { useRepos, type Repo } from "@/entities/repo";
import { toast } from "@/shared/lib";

/** Dropping more files than this opens the first few only: every one is a tab and a read. */
export const MAX_DROPPED_TABS = 10;

/**
 * Opens the files among dropped `paths` (folders are skipped) as tabs of `repo`, wherever they
 * are on disk. With `show`, the last one is brought forward (a drop on the File view); otherwise
 * they are added in the background and the view stays as it is (a drop on a terminal, which is
 * there to type the paths).
 */
export async function openDropped(repo: Repo, paths: string[], show: boolean): Promise<void> {
  let files: string[];
  try {
    files = await filesAmong(paths);
  } catch {
    return;
  }
  if (files.length === 0) return;
  // The repo may have been closed while the paths were being checked: its tabs must not come back.
  if (!useRepos.getState().repos.some((r) => r.id === repo.id)) return;
  const opened = files.slice(0, MAX_DROPPED_TABS);
  const { add, open } = useSelection.getState();
  opened.forEach((path, i) => (show && i === opened.length - 1 ? open : add)(repo.path, path));
  if (files.length > opened.length) toast.info(`Opened the first ${opened.length} of ${files.length} files`);
}
