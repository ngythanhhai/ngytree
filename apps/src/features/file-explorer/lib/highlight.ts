import type { SearchOptions } from "@/entities/file";

export interface Part {
  text: string;
  hit: boolean;
}

/** The pattern a search query stands for, as the editor side sees it; null when it is empty or not a valid regex. */
export function queryPattern(query: string, options: SearchOptions): RegExp | null {
  if (!query) return null;
  const source = options.regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  try {
    return new RegExp(options.whole_word ? `\\b(?:${source})\\b` : source, options.case_sensitive ? "gu" : "giu");
  } catch {
    return null;
  }
}

/** `text` cut into the parts that match the query and the parts between them. */
export function highlightParts(text: string, query: string, options: SearchOptions): Part[] {
  const pattern = queryPattern(query, options);
  if (!pattern) return [{ text, hit: false }];
  const parts: Part[] = [];
  let at = 0;
  for (const m of text.matchAll(pattern)) {
    // A pattern that can match nothing (`a*`) would otherwise mark empty parts.
    if (m[0] === "") continue;
    if (m.index > at) parts.push({ text: text.slice(at, m.index), hit: false });
    parts.push({ text: m[0], hit: true });
    at = m.index + m[0].length;
  }
  if (at < text.length) parts.push({ text: text.slice(at), hit: false });
  return parts.length > 0 ? parts : [{ text, hit: false }];
}
