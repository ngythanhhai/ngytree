export interface DirEntry {
  name: string;
  path: string;
  is_dir: boolean;
  is_symlink: boolean;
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
