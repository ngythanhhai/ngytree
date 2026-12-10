/** How the File tab shows a file: as media, as a diff against HEAD, or in the editor. */
export type FileView = "preview" | "diff" | "editor";

/**
 * The views a file offers, the one it opens in first. Media shows as a
 * preview; media that can also be edited as `text` (SVG, or a file with
 * unsaved edits) can switch to the editor and, when git reports it changed,
 * to a diff. A deleted file offers only what can still be shown without a
 * copy on disk.
 */
export function viewsFor({ media, text, canDiff, deleted }: { media: boolean; text: boolean; canDiff: boolean; deleted: boolean }): FileView[] {
  if (media && !text) return ["preview"];
  if (deleted) return ["diff"];
  const views: FileView[] = media ? ["preview"] : [];
  if (canDiff) views.push("diff");
  views.push("editor");
  return views;
}
