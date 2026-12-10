import { useRepos } from "@/entities/repo";
import { otherRepoAround } from "../lib/open-repos";

/** Why `path` may not be renamed, moved or deleted from the tree: it is, or holds, another open repo. */
export function holdsOpenRepo(path: string): string | null {
  const repo = useRepos.getState().repos.find((r) => r.path === path || r.path.startsWith(`${path}/`));
  return repo ? `${repo.name} is open in NgyTree; close it first` : null;
}

/** Why `path` may not take part in a move from the tree of `root`: it is inside another open repo. */
export function insideOtherRepo(path: string, root: string): string | null {
  const name = otherRepoAround(path, useRepos.getState().repos, root);
  return name ? `${name} is open in NgyTree; moving into or out of it is not allowed` : null;
}
