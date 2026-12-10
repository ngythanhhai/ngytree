/** Characters a POSIX shell takes literally in a word. Letters in any script are safe too. */
const SAFE = /^[\p{L}\p{N}_\-.,:/@%+=]+$/u;

/** One path as a single shell word: left bare when it needs no quoting, else in single quotes. */
export function shellQuote(path: string): string {
  if (SAFE.test(path)) return path;
  return `'${path.replace(/'/g, "'\\''")}'`;
}

/** Paths ready to paste after a command: quoted, space-separated, with a space after the last. */
export function pastePaths(paths: string[]): string {
  return paths.length === 0 ? "" : `${paths.map(shellQuote).join(" ")} `;
}
