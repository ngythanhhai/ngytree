import { isAtOrUnder } from "@/entities/file";
import { dirname } from "@/shared/lib";

/**
 * The folder an entry dragged over `over` would move into, or null when it should not move:
 * it is already in that folder, or a folder would go into itself. `over` is the row under the
 * pointer (a folder takes the entry in, a file means the folder it sits in), or null for the empty
 * part of the tree, which is the repo root.
 */
export function destinationFor(
  entry: { path: string; isDir: boolean },
  over: { path: string; isDir: boolean } | null,
  root: string,
): string | null {
  const dest = over === null ? root : over.isDir ? over.path : dirname(over.path);
  if (dest === dirname(entry.path)) return null;
  if (entry.isDir && isAtOrUnder(dest, entry.path)) return null;
  return dest;
}
