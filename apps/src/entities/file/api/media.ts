import { convertFileSrc } from "@tauri-apps/api/core";

/**
 * The URL the webview loads a media file from: the backend's `ngymedia` scheme,
 * which serves only media files inside `root`. A new `version` (such as the
 * file's stamp) makes a new URL, so a file changed on disk loads again.
 */
export function mediaUrl(root: string, path: string, version?: string): string {
  const url = `${convertFileSrc(path, "ngymedia")}?root=${encodeURIComponent(root)}`;
  return version ? `${url}&v=${encodeURIComponent(version)}` : url;
}
