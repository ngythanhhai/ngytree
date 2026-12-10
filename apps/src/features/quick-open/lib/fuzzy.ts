import { basename } from "@/shared/lib";

const SEPARATORS = new Set(["/", ".", "-", "_", " "]);

/**
 * How well `query` finds `path`, higher is better; null when it does not. A name that starts with
 * the query beats one that contains it, which beats the query inside the folder part, which beats
 * its letters appearing in order (with a bonus for runs and for word starts).
 */
export function fuzzyScore(query: string, path: string): number | null {
  const q = query.trim().replace(/\\/g, "/").toLowerCase();
  if (!q) return 0;
  const p = path.toLowerCase();
  const name = basename(p);
  const penalty = p.length * 0.1;
  if (name.startsWith(q)) return 1000 - penalty;
  const inName = name.indexOf(q);
  if (inName >= 0) return 800 - inName * 2 - penalty;
  const inPath = p.indexOf(q);
  if (inPath >= 0) return 600 - inPath * 0.5 - penalty;

  let score = 200 - penalty;
  let at = -1;
  for (const ch of q) {
    const next = p.indexOf(ch, at + 1);
    if (next < 0) return null;
    if (next === at + 1) score += 5;
    else score -= Math.min(next - at - 1, 10) * 0.5;
    if (next === 0 || SEPARATORS.has(p[next - 1])) score += 3;
    at = next;
  }
  return score;
}

/**
 * The files that match `query`, best first, at most `limit`. With no query, the `recent` files
 * come first (those that are in `files`), then the rest in order.
 */
export function filterFiles(files: readonly string[], query: string, limit: number, recent: readonly string[] = []): string[] {
  if (!query.trim()) {
    const known = new Set(files);
    const first = recent.filter((f) => known.has(f));
    const rest = files.filter((f) => !first.includes(f));
    return [...first, ...rest].slice(0, limit);
  }
  const scored: { file: string; score: number }[] = [];
  for (const file of files) {
    const score = fuzzyScore(query, file);
    if (score !== null) scored.push({ file, score });
  }
  scored.sort((a, b) => b.score - a.score || a.file.length - b.file.length || (a.file < b.file ? -1 : 1));
  return scored.slice(0, limit).map((s) => s.file);
}
