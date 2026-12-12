export type { Repo, GitStatus, GitEntry, ChangeKind } from "./model/types";
export { useRepos, useActiveRepo, RECENT_LIMIT } from "./model/repos";
export { useGit, useGitStatus, useGitPolling, refreshGit, NOT_A_REPO } from "./model/git";
export { badgeFor, groupChanges } from "./lib/changes";
export type { Badge, ChangeRow } from "./lib/changes";
export { gitStage, gitUnstage, gitCommit } from "./api/git";
