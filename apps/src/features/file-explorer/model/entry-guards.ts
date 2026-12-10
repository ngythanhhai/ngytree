import { useRepos } from "@/entities/repo";

/** Why `path` may not be renamed, moved or deleted from the tree: it is, or holds, another open repo. */
export function holdsOpenRepo(path: string): string | null {
  const repo = useRepos.getState().repos.find((r) => r.path === path || r.path.startsWith(`${path}/`));
  return repo ? `${repo.name} is open in NgyTree; close it first` : null;
}
