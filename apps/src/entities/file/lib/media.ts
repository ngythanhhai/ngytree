import { basename, extension } from "@/shared/lib";

export type MediaKind = "image" | "video" | "audio";

/**
 * Files the viewer shows instead of the editor: common formats a system webview
 * plays. Keep in step with `MEDIA_TYPES` in crates/ngytree-core/src/media.rs,
 * which serves them.
 */
const KINDS: Record<string, MediaKind> = {
  png: "image", jpg: "image", jpeg: "image", gif: "image", webp: "image", avif: "image", svg: "image", bmp: "image", ico: "image",
  mp4: "video", m4v: "video", mov: "video", webm: "video",
  mp3: "audio", m4a: "audio", aac: "audio", wav: "audio", flac: "audio", ogg: "audio", oga: "audio", opus: "audio",
};

/** Whether `path` is an image, video or audio file the viewer shows; `null` for anything else. */
export const mediaKind = (path: string): MediaKind | null => KINDS[extension(basename(path))] ?? null;

/** Media that is also text (SVG), so it can open in the editor as well. */
export const isTextMedia = (path: string): boolean => extension(basename(path)) === "svg";
