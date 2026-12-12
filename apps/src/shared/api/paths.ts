import { call } from "./invoke";

/** Which of the absolute `paths` no longer exist. Says nothing else about a path. */
export const pathsMissing = (paths: string[]) => call<string[]>("paths_missing", { paths });
