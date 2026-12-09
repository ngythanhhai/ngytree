import { call } from "@/shared/api";
import type { DirEntry, EncodingInfo, EntryKind, FileContent } from "../model/types";

export const listEncodings = () => call<EncodingInfo[]>("list_encodings");

export const listDir = (root: string, dir: string) => call<DirEntry[]>("list_dir", { root, dir });

export const readFile = (root: string, path: string, encoding?: string) =>
  call<FileContent>("read_file", { root, path, encoding: encoding ?? null });

export const writeFile = (root: string, path: string, text: string, encoding: string, bom: boolean) =>
  call<void>("write_file", { root, path, text, encoding, bom });

/** Creates a file or folder. `name` may contain "/" to create folders on the way. Resolves the new path. */
export const createEntry = (root: string, parent: string, name: string, kind: EntryKind) =>
  call<string>("create_entry", { root, parent, name, kind });

export const readHeadFile = (root: string, path: string, encoding?: string) =>
  call<FileContent | null>("git_head_file", { root, path, encoding: encoding ?? null });
