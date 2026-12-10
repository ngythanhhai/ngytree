import { useEffect, useRef, useState } from "react";
import { fileStamp, isTextMedia, mediaUrl, type MediaKind } from "@/entities/file";
import { errorMessage, revealInFileManager } from "@/shared/api";
import { toast } from "@/shared/lib";
import { Button } from "@/shared/ui/button";
import { formatSize } from "../lib/format";
import { DISK_CHECK_MS } from "../model/disk-check";
import { ImageView } from "./ImageView";
import { Message } from "./Message";
import { AudioView, VideoView } from "./PlayerView";

/**
 * Images over this size are not loaded. The backend will not send a file this
 * large in one piece either (`MAX_WHOLE_BYTES` in crates/ngytree-core/src/media.rs).
 */
const MAX_IMAGE_BYTES = 256 * 1024 * 1024;

type Source =
  | { status: "loading" }
  | { status: "ready"; url: string; size: number }
  | { status: "gone" }
  | { status: "error"; error: string };

/**
 * The URL to load the file from. While `active`, the file is checked when the
 * window regains focus and every few seconds; a change on disk (an agent
 * writing a new screenshot, say) gives a new URL, so the view loads it again.
 */
function useSource(root: string, path: string, active: boolean) {
  const [source, setSource] = useState<Source>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const version = useRef<string | null>(null);

  useEffect(() => {
    if (!active) return;
    let live = true;
    const check = async () => {
      try {
        const stamp = await fileStamp(root, path);
        if (!live) return;
        if (!stamp) {
          version.current = null;
          setSource({ status: "gone" });
          return;
        }
        const next = `${stamp.modified}-${stamp.size}`;
        if (next === version.current) return;
        version.current = next;
        setSource({ status: "ready", url: mediaUrl(root, path, next), size: stamp.size });
      } catch (e) {
        if (!live) return;
        version.current = null;
        setSource({ status: "error", error: errorMessage(e) });
      }
    };
    void check();
    const timer = setInterval(() => {
      if (!document.hidden) void check();
    }, DISK_CHECK_MS);
    window.addEventListener("focus", check);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener("focus", check);
    };
  }, [root, path, active, attempt]);

  return { source, retry: () => setAttempt((n) => n + 1) };
}

const CANNOT: Record<MediaKind, string> = {
  image: "Can't show this image",
  video: "Can't play this video",
  audio: "Can't play this audio file",
};

/**
 * An image, video or audio file in the File tab, read straight from disk. Its
 * details and controls go into `toolbar`, a slot in the tab's header.
 */
export function MediaView({
  root,
  path,
  kind,
  deleted,
  dirty,
  visible,
  focusKey,
  toolbar,
}: {
  root: string;
  path: string;
  kind: MediaKind;
  /** Git reports the file deleted: there is nothing on disk to show. */
  deleted: boolean;
  dirty: boolean;
  visible: boolean;
  focusKey?: number;
  toolbar: HTMLElement | null;
}) {
  const { source, retry } = useSource(root, path, visible && !deleted);
  /** The URL that failed to load. A new copy on disk gets a new URL and another try. */
  const [failed, setFailed] = useState<string | null>(null);

  // The view takes the keyboard once each time the file is picked or the tab shows. Not
  // when it comes back after a message (a copy on disk caught half-written), which
  // would take the keyboard from whatever the user is typing in.
  const focused = useRef<{ key?: number } | null>(null);
  useEffect(() => {
    if (!visible) focused.current = null;
  }, [visible]);
  const claimFocus = () => {
    if (!visible || (focused.current && focused.current.key === focusKey)) return false;
    focused.current = { key: focusKey };
    return true;
  };

  let body: React.ReactNode = null;
  if (deleted) {
    body = <Message title="Deleted">There is no copy on disk to show.</Message>;
  } else if (source.status === "gone") {
    body = <Message title="This file is gone">It was moved or deleted on disk.</Message>;
  } else if (source.status === "error") {
    body = (
      <Message title="Could not open this file">
        <p>{source.error}</p>
        <Button className="mt-3" size="sm" variant="outline" onClick={retry}>
          Try again
        </Button>
      </Message>
    );
  } else if (source.status === "ready" && kind === "image" && source.size > MAX_IMAGE_BYTES) {
    body = (
      <Message title="This image is too large to show here">
        <p>{formatSize(source.size)}. Images over 256 MB are not opened.</p>
      </Message>
    );
  } else if (source.status === "ready" && failed === source.url) {
    body = (
      <Message title={CANNOT[kind]}>
        <p>The system web view does not support its format or codec. Open it in another app.</p>
        <Button
          className="mt-3"
          size="sm"
          variant="outline"
          onClick={() => revealInFileManager(path).catch(() => toast.error("Could not show it in the file manager"))}
        >
          Reveal in Finder
        </Button>
      </Message>
    );
  } else if (source.status === "ready") {
    const url = source.url;
    const shared = { src: url, size: source.size, toolbar, visible, focusKey, claimFocus, onError: () => setFailed(url) };
    body =
      kind === "image" ? (
        <ImageView {...shared} vector={isTextMedia(path)} dirty={dirty} />
      ) : kind === "video" ? (
        <VideoView {...shared} />
      ) : (
        <AudioView {...shared} />
      );
  }

  return <div className="absolute inset-0 bg-background">{body}</div>;
}
