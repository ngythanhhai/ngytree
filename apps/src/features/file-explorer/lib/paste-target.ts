import { dirname } from "@/shared/lib";

/**
 * The folder a paste goes into: the folder picked in the tree, the folder of the file picked, or
 * the repo root when nothing is. Pasting onto the very entry that was copied means beside it, so
 * copying a folder and pasting with it still picked makes "name copy" next to it. So does pasting
 * again after a paste (`fresh`: the picked entry is the copy just made, not one the user chose), so
 * `⌘V` twice makes "name copy" and "name copy 2" instead of nesting the second inside the first.
 */
export function pasteTarget(
  copied: { path: string },
  picked: { path: string; isDir: boolean; fresh?: boolean } | null,
  root: string,
): string {
  const dir = picked === null ? root : picked.isDir && !picked.fresh ? picked.path : dirname(picked.path);
  return dir === copied.path ? dirname(copied.path) : dir;
}
