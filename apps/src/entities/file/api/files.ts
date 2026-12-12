import { call } from "@/shared/api";
import type { DirEntry, EncodingInfo, EntryKind, FileContent, FileStamp } from "../model/types";

export const listEncodings = () => call<EncodingInfo[]>("list_encodings");

export const listDir = (root: string, dir: string) => call<DirEntry[]>("list_dir", { root, dir });

export const readFile = (root: string, path: string, encoding?: string) =>
  call<FileContent>("read_file", { root, path, encoding: encoding ?? null });

/**
 * Writes a file and resolves its new stamp. With `expected`, rejects with a
 * `conflict` error instead of overwriting a file that changed since it was read.
 */
export const writeFile = (
  root: string,
  path: string,
  text: string,
  encoding: string,
  bom: boolean,
  expected: FileStamp | null,
) => call<FileStamp>("write_file", { root, path, text, encoding, bom, expected });

/** The file's current stamp, or null when it is gone. */
export const fileStamp = (root: string, path: string) => call<FileStamp | null>("file_stamp", { root, path });

/** Creates a file or folder. `name` may contain "/" to create folders on the way. Resolves the new path. */
export const createEntry = (root: string, parent: string, name: string, kind: EntryKind) =>
  call<string>("create_entry", { root, parent, name, kind });

/** Renames a file or folder within its folder. Never overwrites. Resolves the new path. */
export const renameEntry = (root: string, path: string, newName: string) =>
  call<string>("rename_entry", { root, path, newName });

/** Moves a file or folder into another folder of the repo, keeping its name. Never overwrites. Resolves the new path. */
export const moveEntry = (root: string, path: string, destDir: string) =>
  call<string>("move_entry", { root, path, destDir });

/**
 * Copies a file or folder, with everything in it, into a folder of the repo. The copy keeps its
 * name, or becomes "name copy" when that is taken there. Never overwrites. Resolves the new path.
 */
export const copyEntry = (root: string, path: string, destDir: string) =>
  call<string>("copy_entry", { root, path, destDir });

/**
 * Which of the absolute `paths` are files, for files dropped on the window (they may be folders,
 * and live anywhere). A symlink to a file comes back as the file it points at.
 */
export const filesAmong = (paths: string[]) => call<string[]>("files_among", { paths });

/** Moves a file or folder, with everything in it, to the Trash. */
export const deleteEntry = (root: string, path: string) => call<void>("delete_entry", { root, path });

export const readHeadFile = (root: string, path: string, encoding?: string) =>
  call<FileContent | null>("git_head_file", { root, path, encoding: encoding ?? null });
