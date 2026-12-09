import { useEffect, useRef } from "react";
import { getTerminal, useSessions } from "@/entities/session";
import { cn } from "@/shared/lib";

/** Attaches the session's xterm to a div, and keeps it sized to that div. */
export function TerminalView({ id, shown }: { id: number; shown: boolean }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    const entry = getTerminal(id);
    if (!el || !entry) return;
    if (!entry.host) {
      entry.term.open(el);
      entry.host = el;
    }
    const observer = new ResizeObserver(() => {
      // A hidden terminal has no size; fitting it would collapse it to one cell.
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        try {
          entry.fit.fit();
        } catch {
          /* xterm throws while it has no layout yet */
        }
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [id]);

  useEffect(() => {
    if (!shown) return;
    const entry = getTerminal(id);
    const frame = requestAnimationFrame(() => {
      try {
        entry?.fit.fit();
      } catch {
        /* see above */
      }
      entry?.term.focus();
    });
    if (useSessions.getState().sessions.find((s) => s.id === id)?.unread) {
      useSessions.getState().patch(id, { unread: false });
    }
    return () => cancelAnimationFrame(frame);
  }, [shown, id]);

  return <div ref={ref} className={cn("absolute inset-0", !shown && "hidden")} />;
}
