import { call } from "@/shared/api";
import type { SearchOptions, SearchResult } from "../model/search";

/** Finds text in the files of the repo at `root` (git grep): ignored and binary files are skipped. */
export const searchText = (root: string, query: string, options: SearchOptions) =>
  call<SearchResult>("search_text", { root, query, options });

/** Every file of the repo, relative to `root`, for "Go to file". */
export const listFiles = (root: string) => call<string[]>("list_files", { root });
