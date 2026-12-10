import type { Repo } from "@/entities/repo";
import { startSession, useSessions } from "@/entities/session";

/** Splits the repo's terminal view with a new shell on the right, or goes back to one pane. */
export async function toggleSplit(repo: Repo): Promise<void> {
  const state = useSessions.getState();
  if (state.splitByRepo[repo.id]) {
    state.unsplit(repo.id);
    return;
  }
  const shown = state.activeByRepo[repo.id];
  const id = await startSession(repo.id, repo.path);
  // With no terminal before, the new one simply fills the view.
  if (id !== null && shown !== undefined) useSessions.getState().split(repo.id, id, shown);
}
