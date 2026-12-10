import type { SearchOptions } from "@/entities/file";

export interface Part {
  text: string;
  hit: boolean;
}

const WORD_CHAR = /[\p{L}\p{N}_]/u;

/** A regex with a group that is itself repeated, such as `(a+)+`, can take a browser's regex engine very long on some text. */
const NESTED_REPEAT = /\([^)]*[+*][^)]*\)[+*{]/;

/**
 * The pattern a search query stands for, as the highlighter sees it; null when it is empty, not a
 * valid regex, or a regex risky enough to skip. Whole-word is checked by `highlightParts`, since
 * a regex `\b` only knows ASCII letters.
 */
export function queryPattern(query: string, options: SearchOptions): RegExp | null {
  if (!query) return null;
  if (options.regex && NESTED_REPEAT.test(query)) return null;
  const source = options.regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  try {
    return new RegExp(source, options.case_sensitive ? "gu" : "giu");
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
    if (options.whole_word) {
      const before = text.slice(0, m.index).match(/.$/su)?.[0] ?? "";
      const after = text.slice(m.index + m[0].length).match(/^./su)?.[0] ?? "";
      if (WORD_CHAR.test(before) || WORD_CHAR.test(after)) continue;
    }
    if (m.index > at) parts.push({ text: text.slice(at, m.index), hit: false });
    parts.push({ text: m[0], hit: true });
    at = m.index + m[0].length;
  }
  if (at < text.length) parts.push({ text: text.slice(at), hit: false });
  return parts.length > 0 ? parts : [{ text, hit: false }];
}
