import { useEffect, useRef } from "react";
import { getTerminal, useSessions } from "@/entities/session";
import { cn } from "@/shared/lib";

/** Where a terminal sits: the whole view, one pane of a split, or nowhere. */
export type Place = { kind: "hidden" } | { kind: "full" } | { kind: "left" | "right"; ratio: number };

function placeStyle(place: Place): React.CSSProperties | undefined {
  if (place.kind === "left") return { left: 0, right: `${(1 - place.ratio) * 100}%` };
  if (place.kind === "right") return { left: `${place.ratio * 100}%`, right: 0 };
  return undefined;
}

/**
 * Attaches the session's xterm to a div, and keeps it sized to that div. The
 * focused terminal takes the keyboard; in a split the other pane is marked
 * unfocused, and clicking it calls `onFocusPane`.
 */
export function TerminalView({
  id,
  place,
  focused,
  dropping = false,
  onFocusPane,
}: {
  id: number;
  place: Place;
  focused: boolean;
  /** Files are being dragged over this terminal. */
  dropping?: boolean;
  onFocusPane?: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const shown = place.kind !== "hidden";
  const split = place.kind === "left" || place.kind === "right";

  useEffect(() => {
    const el = ref.current;
    const entry = getTerminal(id);
    if (!el || !entry) return;
    if (!entry.host) {
      entry.term.open(el);
      entry.host = el;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fit = () => {
      // A hidden terminal has no size; fitting it would collapse it to one cell.
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        try {
          entry.fit.fit();
        } catch {
          /* xterm throws while it has no layout yet */
        }
      }
    };
    // Each fit that changes the size resizes the PTY, and a TUI such as an agent
    // redraws on every resize: while a divider or the window is being dragged,
    // fit once it settles.
    const observer = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(fit, 60);
    });
    observer.observe(el);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [id]);

  useEffect(() => {
    if (!shown) return;
    const { sessions, patch, setVisible } = useSessions.getState();
    if (sessions.find((s) => s.id === id)?.unread) patch(id, { unread: false });
    setVisible(id, true);
    return () => useSessions.getState().setVisible(id, false);
  }, [shown, id]);

  useEffect(() => {
    if (!shown || !focused) return;
    const entry = getTerminal(id);
    const frame = requestAnimationFrame(() => {
      try {
        entry?.fit.fit();
      } catch {
        /* see above */
      }
      entry?.term.focus();
    });
    return () => cancelAnimationFrame(frame);
    // `place.kind` too: after going back to one pane the terminal that stays takes the keyboard again.
  }, [shown, focused, id, place.kind]);

  return (
    <div
      className={cn("absolute inset-y-0", place.kind === "full" && "inset-x-0", !shown && "hidden")}
      style={placeStyle(place)}
      data-terminal-id={id}
      onPointerDownCapture={() => {
        if (split && !focused) onFocusPane?.();
      }}
    >
      <div ref={ref} className="absolute inset-0" />
      {dropping && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 z-10 rounded-sm bg-primary/5 ring-2 ring-primary/60 ring-inset"
        />
      )}
      {split && (
        <span
          aria-hidden
          className={cn(
            "pointer-events-none absolute inset-x-0 top-0 h-0.5 transition-colors",
            focused ? "bg-repo/70" : "bg-transparent",
          )}
        />
      )}
    </div>
  );
}
