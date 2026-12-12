export interface DirEntry {
  name: string;
  path: string;
  is_dir: boolean;
  is_symlink: boolean;
  /** Git ignores it (a tracked file never is, and what is inside an ignored folder is). False for system files, which are not asked about. */
  ignored: boolean;
  /** Metadata the system keeps in the folder (`.DS_Store`, `Thumbs.db`). */
  system: boolean;
}

export interface TextFile {
  text: string;
  /** Canonical name of the encoding used to decode, for example "Shift_JIS". */
  encoding: string;
  bom: boolean;
  /** The encoding was guessed, not requested. */
  detected: boolean;
  /** Some bytes were invalid for the encoding. Saving would corrupt the file. */
  lossy: boolean;
  size: number;
  /** When the file was last modified, in milliseconds since the Unix epoch. */
  modified?: number;
}

/** Size and modification time of a file: equal stamps mean it very likely did not change. */
export interface FileStamp {
  size: number;
  modified: number;
}

export type FileContent =
  | ({ kind: "text" } & TextFile)
  | { kind: "binary"; size: number }
  | { kind: "too_large"; size: number; limit: number };

export interface EncodingInfo {
  name: string;
  label: string;
}

export type EntryKind = "file" | "dir";
