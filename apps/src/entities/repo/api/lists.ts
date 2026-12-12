import { call } from "@/shared/api";
import type { Branch, Issue, Listing, PullRequest } from "../model/types";

/** Local branches, newest commit first. Empty outside a repo. */
export const gitBranches = (root: string) => call<Branch[]>("git_branches", { root });

/** Open pull requests of the repo's GitHub project, read through the GitHub CLI. */
export const githubPulls = (root: string) => call<Listing<PullRequest>>("github_pulls", { root });

/** Open issues of the repo's GitHub project, read through the GitHub CLI. */
export const githubIssues = (root: string) => call<Listing<Issue>>("github_issues", { root });
