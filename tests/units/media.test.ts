import { describe, expect, it, vi } from "vitest";
import { isTextMedia, mediaKind } from "@/entities/file/lib/media";
import { mediaUrl } from "@/entities/file/api/media";
import { formatSize, playLength } from "@/features/editor/lib/format";
import { clampZoom, fitScale, MAX_ZOOM, MIN_ZOOM, stepZoom } from "@/features/editor/lib/zoom";
import { viewsFor } from "@/features/editor/model/views";

// Tauri's convertFileSrc asks the webview's internals; this is what they do on macOS and Linux.
vi.stubGlobal("window", {
  __TAURI_INTERNALS__: {
    convertFileSrc: (path: string, protocol: string) => `${protocol}://localhost/${encodeURIComponent(path)}`,
  },
});

describe("media files", () => {
  it("knows common image, video and audio formats in any case", () => {
    expect(mediaKind("/repo/shot.PNG")).toBe("image");
    expect(mediaKind("/repo/icon.svg")).toBe("image");
    expect(mediaKind("/repo/demo.mov")).toBe("video");
    expect(mediaKind("/repo/demo.webm")).toBe("video");
    expect(mediaKind("/repo/beep.mp3")).toBe("audio");
    expect(mediaKind("C:\\repo\\voice.m4a")).toBe("audio");
  });

  it("leaves everything else to the editor", () => {
    expect(mediaKind("/repo/main.ts")).toBeNull();
    expect(mediaKind("/repo/old.avi")).toBeNull();
    expect(mediaKind("/repo/png")).toBeNull();
    // A dot in a folder name is not an extension.
    expect(mediaKind("/repo/assets.png/README")).toBeNull();
  });

  it("treats only SVG as media that is also text", () => {
    expect(isTextMedia("/repo/logo.SVG")).toBe(true);
    expect(isTextMedia("/repo/logo.png")).toBe(false);
  });

  it("builds the scheme URL with the root and an optional version", () => {
    expect(mediaUrl("/my repo", "/my repo/a#1.png")).toBe("ngymedia://localhost/%2Fmy%20repo%2Fa%231.png?root=%2Fmy%20repo");
    expect(mediaUrl("/r", "/r/a.png", "17-42")).toBe("ngymedia://localhost/%2Fr%2Fa.png?root=%2Fr&v=17-42");
  });
});

describe("file views", () => {
  const views = (o: Partial<Parameters<typeof viewsFor>[0]>) => viewsFor({ media: false, text: false, canDiff: false, deleted: false, ...o });

  it("opens text in the editor, or as a diff when it changed", () => {
    expect(views({})).toEqual(["editor"]);
    expect(views({ canDiff: true })).toEqual(["diff", "editor"]);
    expect(views({ canDiff: true, deleted: true })).toEqual(["diff"]);
  });

  it("previews media, and lets an SVG switch to the diff and the editor", () => {
    expect(views({ media: true })).toEqual(["preview"]);
    expect(views({ media: true, canDiff: true })).toEqual(["preview"]);
    expect(views({ media: true, text: true })).toEqual(["preview", "editor"]);
    expect(views({ media: true, text: true, canDiff: true })).toEqual(["preview", "diff", "editor"]);
  });

  it("shows a deleted SVG as its diff, and other deleted media as a preview that says so", () => {
    expect(views({ media: true, text: true, canDiff: true, deleted: true })).toEqual(["diff"]);
    expect(views({ media: true, canDiff: true, deleted: true })).toEqual(["preview"]);
  });
});

describe("zoom", () => {
  it("fits large images in the box and never enlarges small ones", () => {
    expect(fitScale(2000, 1000, 1000, 1000)).toBe(0.5);
    expect(fitScale(1000, 2000, 1000, 1000)).toBe(0.5);
    expect(fitScale(100, 50, 1000, 1000)).toBe(1);
    expect(fitScale(100, 50, 0, 0)).toBe(1);
  });

  it("enlarges a vector image to fit, within the zoom limit", () => {
    expect(fitScale(24, 24, 480, 600, true)).toBe(20);
    expect(fitScale(2000, 1000, 1000, 1000, true)).toBe(0.5);
    expect(fitScale(1, 1, 5000, 5000, true)).toBe(MAX_ZOOM);
  });

  it("steps between stops, from any scale", () => {
    expect(stepZoom(1, 1)).toBe(1.25);
    expect(stepZoom(1, -1)).toBe(0.75);
    expect(stepZoom(0.8, 1)).toBe(1);
    expect(stepZoom(0.8, -1)).toBe(0.75);
    expect(stepZoom(MAX_ZOOM, 1)).toBe(MAX_ZOOM);
    expect(stepZoom(MIN_ZOOM, -1)).toBe(MIN_ZOOM);
  });

  it("keeps zoom within its limits", () => {
    expect(clampZoom(100)).toBe(MAX_ZOOM);
    expect(clampZoom(0)).toBe(MIN_ZOOM);
  });
});

describe("details", () => {
  it("writes play lengths as a clock", () => {
    expect(playLength(42.4)).toBe("0:42");
    expect(playLength(62)).toBe("1:02");
    expect(playLength(3723)).toBe("1:02:03");
    expect(playLength(Infinity)).toBe("");
    expect(playLength(NaN)).toBe("");
  });

  it("writes sizes in KB or MB", () => {
    expect(formatSize(10)).toBe("1 KB");
    expect(formatSize(250_000)).toBe("244 KB");
    expect(formatSize(5 * 1048576)).toBe("5.0 MB");
    expect(formatSize(undefined)).toBe("");
  });
});
