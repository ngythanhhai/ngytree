/** Whether `path` is `entry` itself or lies inside the folder `entry`. */
export const isAtOrUnder = (path: string, entry: string) => path === entry || path.startsWith(`${entry}/`);

/** `path` after `from` was renamed to `to`; unchanged when it is not at or under `from`. */
export const movedPath = (path: string, from: string, to: string) => (isAtOrUnder(path, from) ? to + path.slice(from.length) : path);
