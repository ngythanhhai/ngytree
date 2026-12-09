import { openUrl, revealItemInDir } from "@tauri-apps/plugin-opener";

export { openUrl };

/** Shows the file or folder in Finder (or the platform's file manager). */
export function revealInFileManager(path: string): Promise<void> {
  return revealItemInDir(path);
}
