import { open } from "@tauri-apps/plugin-dialog";

/** Opens the native folder picker. Resolves null when the user cancels. */
export async function pickFolder(): Promise<string | null> {
  const picked = await open({ directory: true, multiple: false, title: "Open a repo folder" });
  return typeof picked === "string" ? picked : null;
}
