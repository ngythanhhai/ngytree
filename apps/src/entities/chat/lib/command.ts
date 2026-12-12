/** An absolute path cut to its last part. Anything else is left alone. */
function lastPart(token: string): string {
  if (!token.startsWith("/") || token.length < 2) return token;
  const bare = token.replace(/\/+$/, "");
  return bare.slice(bare.lastIndexOf("/") + 1) || token;
}

/**
 * A command line shortened for a list: every absolute path in it is cut to its last
 * part (`/opt/homebrew/bin/python3 /tmp/x/s.py` becomes `python3 s.py`) and runs of
 * whitespace collapse. The full line stays available as the row's title.
 */
export function shortCommand(command: string): string {
  return command.trim().split(/\s+/).map(lastPart).join(" ");
}

/** Programs that run the script they are given, as `python3 s.py` does. */
const INTERPRETER = /^(python[\d.]*|node|nodejs|bun|deno|tsx|ts-node|ruby|perl|php|lua|bash|zsh|sh|dash|fish|ksh|java)$/i;

/**
 * The path of the script a command runs, when the command line names it with an
 * absolute path: the first absolute argument of an interpreter (`python3 /a/s.py`),
 * or the program itself (`/a/run.sh --fast`). `ps` shows no quotes, so a path with
 * a space in it is cut at the space. A relative path (`python3 s.py`) says nothing
 * about where the script is, so there is none then.
 */
export function commandPath(command: string): string | undefined {
  const [program = "", ...args] = command.trim().split(/\s+/);
  const isPath = (t: string) => t.startsWith("/") && t.length > 1;
  const name = program.slice(program.lastIndexOf("/") + 1);
  if (INTERPRETER.test(name)) return args.find(isPath);
  return isPath(program) ? program : undefined;
}
