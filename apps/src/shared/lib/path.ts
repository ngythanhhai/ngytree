/** Path helpers that accept both `/` and `\\` separators. */

export function basename(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

/** The folder part of `path`: "" when it has none, "/" for a file at the filesystem root. */
export function dirname(path: string): string {
  const i = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  if (i < 0) return "";
  return i === 0 ? "/" : path.slice(0, i);
}

export function joinPath(base: string, rel: string): string {
  const sep = base.includes("\\") && !base.includes("/") ? "\\" : "/";
  const cleanBase = base.endsWith(sep) ? base.slice(0, -1) : base;
  return cleanBase + sep + rel.replace(/^[\\/]+/, "").split("/").join(sep);
}

/** `abs` relative to `root` with `/` separators, or `abs` itself when outside `root`. */
export function relativeTo(root: string, abs: string): string {
  const norm = (p: string) => p.split("\\").join("/");
  const r = norm(root).replace(/\/$/, "");
  const a = norm(abs);
  return a.startsWith(r + "/") ? a.slice(r.length + 1) : a;
}

export function extension(name: string): string {
  const i = name.lastIndexOf(".");
  return i > 0 ? name.slice(i + 1).toLowerCase() : "";
}
