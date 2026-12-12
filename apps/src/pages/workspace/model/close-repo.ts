import { closeDocument } from "@/features/editor";
import { forgetMoves, openFilesOf, useSelection } from "@/entities/file";
import { forgetLists, useRepos, type Repo } from "@/entities/repo";
import { closeRepoSessions } from "@/entities/session";

/** Closes a repo: its terminal sessions end and its file tabs close, unsaved edits included. */
export function closeRepo(repo: Repo): void {
  closeRepoSessions(repo.id);
  for (const path of openFilesOf(repo.path)) closeDocument(path);
  useSelection.getState().clear(repo.path);
  forgetMoves(repo.path);
  forgetLists(repo.path);
  useRepos.getState().remove(repo.id);
}
