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
const INTERPRETER = /^(python[\d.]*|node|nodejs|bun|deno|tsx|ts-node|ruby|perl|php|lua|bash|zsh|sh|dash|fish|ksh)$/i;

/** Flags after which an interpreter runs code from the command line, or a module, not a script file. */
const INLINE = new Set(["-c", "-e", "-m", "-p", "-pe", "--eval", "--print"]);

/**
 * The path of the script a command runs, when the command line names it with an
 * absolute path: the first argument of an interpreter that is not a flag
 * (`python3 -u /a/s.py`), or the program itself (`/a/run.sh --fast`). `env` is
 * looked through. Inline code (`bash -c ...`, `python3 -m ...`) has no script. A
 * flag's own value can pass for the script (`node --require /a/x.js /a/s.js`), which
 * is the price of not knowing every program's flags. `ps` shows no quotes, so a
 * path with a space in it is cut at the space. A relative path (`python3 s.py`) says
 * nothing about where the script is, so there is none then.
 */
export function commandPath(command: string): string | undefined {
  const [program = "", ...args] = command.trim().split(/\s+/);
  const isPath = (t: string) => t.startsWith("/") && t.length > 1;
  const name = program.slice(program.lastIndexOf("/") + 1);
  if (name === "env") {
    // `env [-flags] [NAME=value ...] command ...`
    const at = args.findIndex((t) => !t.startsWith("-") && !t.includes("="));
    return at < 0 ? undefined : commandPath(args.slice(at).join(" "));
  }
  if (INTERPRETER.test(name)) {
    for (const arg of args) {
      if (INLINE.has(arg)) return undefined;
      if (!arg.startsWith("-")) return isPath(arg) ? arg : undefined;
    }
    return undefined;
  }
  return isPath(program) ? program : undefined;
}
