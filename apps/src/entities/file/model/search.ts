export interface SearchOptions {
  case_sensitive: boolean;
  whole_word: boolean;
  regex: boolean;
}

export interface SearchMatch {
  /** Relative to the repo, with "/" separators. */
  path: string;
  line: number;
  /** Of the first match on the line, 1-based. */
  column: number;
  text: string;
}

export interface SearchResult {
  matches: SearchMatch[];
  /** There were more matches than were returned. */
  truncated: boolean;
}
