import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AudioLinesIcon } from "lucide-react";
import { formatSize, playLength } from "../lib/format";

interface Props {
  src: string;
  size: number;
  /** The File tab's header, where the file's details go. */
  toolbar: HTMLElement | null;
  visible: boolean;
  /** Changes when the file is picked again, so the player takes the keyboard. */
  focusKey?: number;
  /** Whether the player may take the keyboard now. */
  claimFocus: () => boolean;
  onError: () => void;
}

interface Details {
  width: number;
  height: number;
  seconds: number;
}

/** Pauses when the File tab is hidden, and takes the keyboard (space plays) when it shows. */
function usePlayer<T extends HTMLMediaElement>(visible: boolean, focusKey: number | undefined, claimFocus: () => boolean) {
  const ref = useRef<T>(null);
  const [details, setDetails] = useState<Details | null>(null);
  useEffect(() => {
    if (!visible) ref.current?.pause();
  }, [visible]);
  useEffect(() => {
    if (visible && claimFocus()) ref.current?.focus({ preventScroll: true });
    // claimFocus decides; it is a new function every render.
  }, [visible, focusKey]);
  const onLoadedMetadata = (e: React.SyntheticEvent<HTMLMediaElement>) => {
    const media = e.currentTarget;
    const video = media instanceof HTMLVideoElement ? media : null;
    setDetails({ width: video?.videoWidth ?? 0, height: video?.videoHeight ?? 0, seconds: media.duration });
  };
  return { ref, details, onLoadedMetadata };
}

function Info({ details, size, toolbar }: { details: Details | null; size: number; toolbar: HTMLElement | null }) {
  if (!toolbar) return null;
  const length = details ? playLength(details.seconds) : "";
  return createPortal(
    <span className="flex shrink-0 items-center gap-2.5 text-[0.71875rem] text-dim tabular-nums">
      {details && details.width > 0 && (
        <span title="Width × height in pixels">
          {details.width} × {details.height}
        </span>
      )}
      {length && <span title="Length">{length}</span>}
      <span>{formatSize(size)}</span>
    </span>,
    toolbar,
  );
}

export function VideoView({ src, size, toolbar, visible, focusKey, claimFocus, onError }: Props) {
  const { ref, details, onLoadedMetadata } = usePlayer<HTMLVideoElement>(visible, focusKey, claimFocus);
  return (
    <>
      <Info details={details} size={size} toolbar={toolbar} />
      <div className="absolute inset-0 flex items-center justify-center p-6">
        <video
          ref={ref}
          src={src}
          controls
          playsInline
          preload="metadata"
          onLoadedMetadata={onLoadedMetadata}
          onError={onError}
          className="max-h-full max-w-full rounded-md bg-black outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
        />
      </div>
    </>
  );
}

export function AudioView({ src, size, toolbar, visible, focusKey, claimFocus, onError }: Props) {
  const { ref, details, onLoadedMetadata } = usePlayer<HTMLAudioElement>(visible, focusKey, claimFocus);
  return (
    <>
      <Info details={details} size={size} toolbar={toolbar} />
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-6 p-6">
        <div className="grid size-24 place-items-center rounded-2xl bg-repo/10 text-repo ring-1 ring-repo/25 ring-inset">
          <AudioLinesIcon className="size-10" />
        </div>
        <audio
          ref={ref}
          src={src}
          controls
          preload="metadata"
          onLoadedMetadata={onLoadedMetadata}
          onError={onError}
          className="w-full max-w-md rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
        />
      </div>
    </>
  );
}
