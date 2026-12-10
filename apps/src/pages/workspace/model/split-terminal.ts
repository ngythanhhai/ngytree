import type { Repo } from "@/entities/repo";
import { startSession, useSessions } from "@/entities/session";

/** Repos whose new split shell is still starting. */
const pending = new Set<string>();

/**
 * Splits the repo's terminal view with a new shell on the right, or goes back
 * to one pane. A toggle while the shell is still starting does nothing, so a
 * double press does not start two.
 */
export async function toggleSplit(repo: Repo): Promise<void> {
  if (pending.has(repo.id)) return;
  const state = useSessions.getState();
  if (state.splitByRepo[repo.id]) {
    state.unsplit(repo.id);
    return;
  }
  const shown = state.activeByRepo[repo.id];
  pending.add(repo.id);
  let id: number | null;
  try {
    id = await startSession(repo.id, repo.path);
  } finally {
    pending.delete(repo.id);
  }
  // With no terminal before, the new one simply fills the view.
  if (id !== null && shown !== undefined) useSessions.getState().split(repo.id, id, shown);
}
