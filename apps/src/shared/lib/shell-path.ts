/** Characters a POSIX shell takes literally in a word. Letters in any script are safe too. */
const SAFE = /^[\p{L}\p{N}_\-.,:/@%+=]+$/u;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\x00-\x1f\x7f]/;

/** Escapes for the inside of $'...': control bytes as \xHH, so none reaches the terminal raw. */
const ansiC = (path: string) =>
  path.replace(/[\\']|[\x00-\x1f\x7f]/g, (c) =>
    c === "\\" || c === "'" ? "\\" + c : "\\x" + c.charCodeAt(0).toString(16).padStart(2, "0"),
  );

/**
 * One path as a single shell word: bare when it needs no quoting, else in single quotes.
 * A name with control characters (a newline, an escape) goes in $'...' with them escaped, since
 * a raw escape sequence typed into the terminal could end the paste early and run as input.
 */
export function shellQuote(path: string): string {
  if (SAFE.test(path)) return path;
  if (CONTROL.test(path)) return `$'${ansiC(path)}'`;
  return `'${path.replace(/'/g, "'\\''")}'`;
}

/** Paths ready to paste after a command: quoted, space-separated, with a space after the last. */
export function pastePaths(paths: string[]): string {
  return paths.length === 0 ? "" : `${paths.map(shellQuote).join(" ")} `;
}
