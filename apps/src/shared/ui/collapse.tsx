import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/shared/lib/utils";
import { slideDuration, SLIDE_EASE } from "./motion";

/**
 * Slides its content open and closed. Closed content is unmounted once the
 * slide ends, so whatever it polls stops too. Taller content slides for longer,
 * so a long chat does not snap open.
 *
 * While it slides it carries `data-animating`: a scroll area inside should hide
 * its overflow then (`in-data-animating:overflow-hidden`), or its scrollbar
 * flashes as the height passes through sizes smaller than the content.
 */
export function Collapse({
  open,
  children,
  className,
  innerClassName,
}: {
  open: boolean;
  children: ReactNode;
  className?: string;
  innerClassName?: string;
}) {
  const inner = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(open);
  const [expanded, setExpanded] = useState(open);
  const [animating, setAnimating] = useState(false);
  const [duration, setDuration] = useState(slideDuration(0));

  useEffect(() => {
    let frame = 0;
    let timer = 0;
    const settle = (ms: number) => {
      timer = window.setTimeout(() => {
        setAnimating(false);
        if (!open) setMounted(false);
      }, ms + 40);
    };
    if (open) {
      setMounted(true);
      // Let the closed state paint first, or there is nothing to animate from.
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          const ms = slideDuration(inner.current?.scrollHeight ?? 0);
          setDuration(ms);
          setAnimating(true);
          setExpanded(true);
          settle(ms);
        });
      });
    } else {
      const ms = slideDuration(inner.current?.offsetHeight ?? 0);
      setDuration(ms);
      setAnimating(true);
      setExpanded(false);
      settle(ms);
    }
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [open]);

  if (!mounted) return null;
  const settled = expanded && !animating;
  return (
    <div
      inert={!open}
      data-animating={animating || undefined}
      style={{ transitionDuration: `${duration}ms`, transitionTimingFunction: SLIDE_EASE }}
      className={cn(
        // minmax(0, 1fr): without it the column grows to the widest unbreakable
        // line inside (truncated text), and the content overflows the sidebar.
        "grid grid-cols-[minmax(0,1fr)] transition-[grid-template-rows,opacity] motion-reduce:transition-none",
        expanded ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
        className,
      )}
    >
      {/* Clip only while moving or shut, so focus rings inside are not cut off once open. */}
      <div ref={inner} className={cn("min-h-0 min-w-0", !settled && "overflow-hidden", innerClassName)}>
        {children}
      </div>
    </div>
  );
}
