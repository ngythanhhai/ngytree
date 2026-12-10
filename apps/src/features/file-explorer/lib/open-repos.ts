/** Folders of the other repos that are open, given the open repos and the one whose tree this is. */
export function otherRepoAround(path: string, repos: { name: string; path: string }[], root: string): string | null {
  const other = repos.find((r) => r.path !== root && (path === r.path || path.startsWith(`${r.path}/`)));
  return other ? other.name : null;
}
