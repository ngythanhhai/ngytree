/**
 * A command line shortened for a list: the program's path is cut to its name
 * (`/opt/homebrew/bin/python3 s.py` becomes `python3 s.py`) and runs of
 * whitespace collapse. The full line stays available as the row's title.
 */
export function shortCommand(command: string): string {
  const line = command.trim().replace(/\s+/g, " ");
  if (!line.startsWith("/")) return line;
  const space = line.indexOf(" ");
  const program = space < 0 ? line : line.slice(0, space);
  const name = program.slice(program.lastIndexOf("/") + 1);
  return name ? name + (space < 0 ? "" : line.slice(space)) : line;
}
