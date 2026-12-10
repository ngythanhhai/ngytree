import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MoonIcon, ZoomInIcon, ZoomOutIcon } from "lucide-react";
import { cn } from "@/shared/lib";
import { Button } from "@/shared/ui/button";
import { formatSize } from "../lib/format";
import { clampZoom, fitScale, stepZoom } from "../lib/zoom";

/** Room kept around the image, in CSS pixels. */
const PAD = 24;
/** Size assumed for an image without one of its own, such as an SVG with only a `viewBox`. */
const FALLBACK_SIZE = 512;
/** Zoomed in this far, pixels show as squares instead of being smoothed. */
const PIXELATED_FROM = 2;

type Backdrop = "light" | "dark";
const BACKDROP_KEY = "ngytree.imageBackdrop";

/** A checkerboard behind the image, so transparent parts show as such. The dark one follows the palette. */
const CHECKER: Record<Backdrop, string> = {
  light: "repeating-conic-gradient(#e2e4e8 0 25%, #f7f8fa 0 50%)",
  dark: "repeating-conic-gradient(color-mix(in oklab, var(--foreground) 7%, var(--background)) 0 25%, color-mix(in oklab, var(--foreground) 12%, var(--background)) 0 50%)",
};

function savedBackdrop(): Backdrop {
  try {
    return localStorage.getItem(BACKDROP_KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

interface Size {
  w: number;
  h: number;
}

/** Where a zoom was aimed: the image point under `ax, ay` (pixels from the view's corner) stays there. */
interface Anchor {
  fx: number;
  fy: number;
  ax: number;
  ay: number;
}

/** Pinch events WebKit sends; the DOM types do not have them. */
type GestureEvent = Event & { scale: number; clientX: number; clientY: number };

function Segment({ pressed, onClick, title, children }: { pressed: boolean; onClick: () => void; title: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      title={title}
      onClick={onClick}
      className={cn(
        "flex h-6 items-center rounded-[5px] px-2 text-[0.75rem] tabular-nums",
        pressed ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

/**
 * An image fitted to the view, or zoomed: buttons, `+` `-` `0` `1`, ⌘ or Ctrl with the
 * wheel, or a pinch. Double-click switches between fit and actual size; drag to pan.
 * Its controls go into `toolbar`, the File tab's header. A `vector` image (SVG) is
 * enlarged to fit, so a 24 px icon fills the view.
 */
export function ImageView({
  src,
  size,
  vector,
  dirty,
  toolbar,
  visible,
  focusKey,
  claimFocus,
  onError,
}: {
  src: string;
  size: number;
  /** An SVG: it may be enlarged to fit, and is never drawn as square pixels. */
  vector: boolean;
  /** The file has unsaved edits in the editor, which the image does not show. */
  dirty: boolean;
  toolbar: HTMLElement | null;
  visible: boolean;
  /** Changes when the file is picked again, so the view takes the keyboard. */
  focusKey?: number;
  /** Whether the view may take the keyboard now. */
  claimFocus: () => boolean;
  onError: () => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const [natural, setNatural] = useState<(Size & { intrinsic: boolean }) | null>(null);
  const [box, setBox] = useState<Size>({ w: 0, h: 0 });
  /** `null` fits the image to the view. */
  const [zoom, setZoom] = useState<number | null>(null);
  const [backdrop, setBackdrop] = useState<Backdrop>(savedBackdrop);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const anchor = useRef<Anchor | null>(null);

  const fit = natural ? fitScale(natural.w, natural.h, box.w - 2 * PAD, box.h - 2 * PAD, vector) : 1;
  const scale = zoom ?? fit;
  const shown = natural ? { w: Math.max(1, Math.floor(natural.w * scale)), h: Math.max(1, Math.floor(natural.h * scale)) } : { w: 0, h: 0 };
  const overflows = natural !== null && (shown.w + 2 * PAD > box.w + 1 || shown.h + 2 * PAD > box.h + 1);

  /** Zooms to `next` (`null` fits), keeping the point under `at` (client coordinates), else the middle, in place. */
  const zoomTo = (next: number | null, at?: { x: number; y: number }) => {
    const view = scroller.current;
    const img = image.current;
    if (view && img && natural) {
      const frame = view.getBoundingClientRect();
      const rect = img.getBoundingClientRect();
      const ax = at ? at.x - frame.left : view.clientWidth / 2;
      const ay = at ? at.y - frame.top : view.clientHeight / 2;
      anchor.current = { fx: (frame.left + ax - rect.left) / rect.width, fy: (frame.top + ay - rect.top) / rect.height, ax, ay };
    }
    const target = next === null ? null : clampZoom(next);
    setZoom(target);
    // Wheel events that arrive before the next render zoom on from here, not from the old scale.
    if (target !== null) latest.current.scale = target;
  };

  // The wheel and pinch listeners are added once; they read the latest values here.
  const latest = useRef({ scale, zoomTo });
  latest.current = { scale, zoomTo };

  useLayoutEffect(() => {
    const view = scroller.current;
    if (!view) return;
    const measure = () => setBox({ w: view.clientWidth, h: view.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(view);
    return () => observer.disconnect();
  }, []);

  // After a zoom, scroll so the point it was aimed at is back under the pointer.
  useLayoutEffect(() => {
    const aim = anchor.current;
    anchor.current = null;
    const view = scroller.current;
    const img = image.current;
    if (!aim || !view || !img) return;
    const frame = view.getBoundingClientRect();
    const rect = img.getBoundingClientRect();
    view.scrollLeft += rect.left + aim.fx * rect.width - (frame.left + aim.ax);
    view.scrollTop += rect.top + aim.fy * rect.height - (frame.top + aim.ay);
  }, [shown.w, shown.h]);

  useEffect(() => {
    const view = scroller.current;
    if (!view) return;
    let pinching = false;
    let pinchFrom = 1;
    const onWheel = (e: WheelEvent) => {
      // A trackpad pinch arrives as a wheel with Ctrl held, except in WebKit, which sends gestures.
      if ((!e.ctrlKey && !e.metaKey) || pinching) return;
      e.preventDefault();
      const delta = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? e.deltaY * 16 : e.deltaY;
      latest.current.zoomTo(latest.current.scale * Math.exp(-delta * 0.01), { x: e.clientX, y: e.clientY });
    };
    const onGestureStart = (e: Event) => {
      e.preventDefault();
      pinching = true;
      pinchFrom = latest.current.scale;
    };
    const onGestureChange = (e: Event) => {
      e.preventDefault();
      const g = e as GestureEvent;
      latest.current.zoomTo(pinchFrom * g.scale, { x: g.clientX, y: g.clientY });
    };
    const onGestureEnd = (e: Event) => {
      e.preventDefault();
      pinching = false;
    };
    view.addEventListener("wheel", onWheel, { passive: false });
    view.addEventListener("gesturestart", onGestureStart);
    view.addEventListener("gesturechange", onGestureChange);
    view.addEventListener("gestureend", onGestureEnd);
    return () => {
      view.removeEventListener("wheel", onWheel);
      view.removeEventListener("gesturestart", onGestureStart);
      view.removeEventListener("gesturechange", onGestureChange);
      view.removeEventListener("gestureend", onGestureEnd);
    };
  }, []);

  useEffect(() => {
    if (visible && claimFocus()) scroller.current?.focus({ preventScroll: true });
    // claimFocus decides; it is a new function every render.
  }, [visible, focusKey]);

  const pickBackdrop = (next: Backdrop) => {
    setBackdrop(next);
    try {
      localStorage.setItem(BACKDROP_KEY, next);
    } catch {
      /* not kept; the choice still holds for now */
    }
  };

  const controls = (
    <div className="flex shrink-0 items-center gap-3">
      {dirty && <span className="text-[0.71875rem] text-modified">Showing the saved file</span>}
      <span className="flex items-center gap-2.5 text-[0.71875rem] text-dim tabular-nums">
        {natural?.intrinsic && (
          <span title="Width × height in pixels">
            {natural.w} × {natural.h}
          </span>
        )}
        <span>{formatSize(size)}</span>
      </span>
      <div className="flex items-center">
        <Button variant="ghost" size="icon-sm" aria-label="Zoom out" title="Zoom out (−)" onClick={() => zoomTo(stepZoom(scale, -1))}>
          <ZoomOutIcon />
        </Button>
        <span className="w-11 text-center text-[0.75rem] text-muted-foreground tabular-nums" aria-live="polite">
          {Math.round(scale * 100)}%
        </span>
        <Button variant="ghost" size="icon-sm" aria-label="Zoom in" title="Zoom in (+)" onClick={() => zoomTo(stepZoom(scale, 1))}>
          <ZoomInIcon />
        </Button>
      </div>
      <div role="group" aria-label="Zoom" className="flex rounded-md bg-muted p-0.5">
        <Segment pressed={zoom === null} onClick={() => zoomTo(null)} title="Fit to the view (0)">
          Fit
        </Segment>
        <Segment pressed={zoom === 1} onClick={() => zoomTo(1)} title="Actual size (1)">
          100%
        </Segment>
      </div>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Dark background"
        aria-pressed={backdrop === "dark"}
        title={backdrop === "dark" ? "Light background behind transparent parts" : "Dark background behind transparent parts"}
        className={backdrop === "dark" ? "bg-muted text-foreground" : "text-muted-foreground"}
        onClick={() => pickBackdrop(backdrop === "dark" ? "light" : "dark")}
      >
        <MoonIcon />
      </Button>
    </div>
  );

  return (
    <>
      {toolbar && createPortal(controls, toolbar)}
      <div
        ref={scroller}
        tabIndex={0}
        aria-label="Image"
        className="absolute inset-0 overflow-auto outline-none"
        style={{ cursor: overflows ? (dragging ? "grabbing" : "grab") : undefined }}
        onKeyDown={(e) => {
          if (e.metaKey || e.ctrlKey || e.altKey) return;
          if (e.key === "+" || e.key === "=") zoomTo(stepZoom(scale, 1));
          else if (e.key === "-") zoomTo(stepZoom(scale, -1));
          else if (e.key === "0") zoomTo(null);
          else if (e.key === "1") zoomTo(1);
          else return;
          e.preventDefault();
        }}
        onDoubleClick={(e) => {
          if (zoom !== null) zoomTo(null);
          // To actual size, or to 200% when fitting already shows it at that size.
          else zoomTo(Math.abs(fit - 1) > 0.001 ? 1 : 2, { x: e.clientX, y: e.clientY });
        }}
        onPointerDown={(e) => {
          const view = e.currentTarget;
          const frame = view.getBoundingClientRect();
          // Leave the scrollbars alone.
          const onBar = e.clientX - frame.left >= view.clientWidth || e.clientY - frame.top >= view.clientHeight;
          if (e.button !== 0 || !overflows || onBar) return;
          drag.current = { x: e.clientX, y: e.clientY, left: view.scrollLeft, top: view.scrollTop };
          view.setPointerCapture(e.pointerId);
          setDragging(true);
        }}
        onPointerMove={(e) => {
          const from = drag.current;
          if (!from) return;
          e.currentTarget.scrollLeft = from.left - (e.clientX - from.x);
          e.currentTarget.scrollTop = from.top - (e.clientY - from.y);
        }}
        onPointerUp={() => {
          drag.current = null;
          setDragging(false);
        }}
        onPointerCancel={() => {
          drag.current = null;
          setDragging(false);
        }}
      >
        <div className="flex min-h-full w-max min-w-full" style={{ padding: PAD }}>
          <img
            ref={image}
            src={src}
            alt=""
            draggable={false}
            onLoad={(e) => {
              const img = e.currentTarget;
              const intrinsic = img.naturalWidth > 0 && img.naturalHeight > 0;
              setNatural({ w: intrinsic ? img.naturalWidth : FALLBACK_SIZE, h: intrinsic ? img.naturalHeight : FALLBACK_SIZE, intrinsic });
            }}
            onError={onError}
            className={cn("m-auto block max-w-none shrink-0", !natural && "invisible", !vector && scale >= PIXELATED_FROM && "[image-rendering:pixelated]")}
            style={{ width: shown.w, height: shown.h, backgroundImage: CHECKER[backdrop], backgroundSize: "16px 16px" }}
          />
        </div>
      </div>
    </>
  );
}
