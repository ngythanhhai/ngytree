import { dirname } from "@/shared/lib";

/** Whether `path` is `entry` itself or lies inside the folder `entry`. */
export const isAtOrUnder = (path: string, entry: string) => path === entry || path.startsWith(`${entry}/`);

/** `path` after `from` was renamed to `to`; unchanged when it is not at or under `from`. */
export const movedPath = (path: string, from: string, to: string) => (isAtOrUnder(path, from) ? to + path.slice(from.length) : path);

/**
 * The folder the backend confines file commands to when working on `path`: the repo itself, or, for
 * a file from outside the repo (dropped in from Finder, say), the folder it sits in.
 */
export const rootFor = (repoRoot: string, path: string) => (isAtOrUnder(path, repoRoot) ? repoRoot : dirname(path));
