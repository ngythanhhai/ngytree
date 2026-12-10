import { call } from "@/shared/api";
import type { GitStatus } from "../model/types";

export const gitStatus = (root: string) => call<GitStatus>("git_status", { root });

/** Stages files as they are now (changes, new files, deletions). Paths are relative to `root`. */
export const gitStage = (root: string, paths: string[]) => call<void>("git_stage", { root, paths });

/** Takes files out of the index, keeping them as they are. Paths are relative to `root`. */
export const gitUnstage = (root: string, paths: string[]) => call<void>("git_unstage", { root, paths });

/** Commits what is staged. Resolves the new commit's short hash; rejects with git's message. */
export const gitCommit = (root: string, message: string) => call<string>("git_commit", { root, message });
