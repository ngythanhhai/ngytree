import { useEffect, useState, type ReactNode } from "react";
import { cn } from "@/shared/lib/utils";

/** Matches `duration-200` below. */
const DURATION_MS = 200;

/**
 * Slides its content open and closed. Closed content is unmounted once the
 * slide ends, so whatever it polls stops too.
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
  const [mounted, setMounted] = useState(open);
  const [expanded, setExpanded] = useState(open);
  const [animating, setAnimating] = useState(false);

  useEffect(() => {
    let frame = 0;
    if (open) {
      setMounted(true);
      // Let the closed state paint first, or there is nothing to animate from.
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          setAnimating(true);
          setExpanded(true);
        });
      });
    } else {
      setAnimating(true);
      setExpanded(false);
    }
    const timer = setTimeout(() => {
      setAnimating(false);
      if (!open) setMounted(false);
    }, DURATION_MS + 40);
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
      className={cn(
        // minmax(0, 1fr): without it the column grows to the widest unbreakable
        // line inside (truncated text), and the content overflows the sidebar.
        "grid grid-cols-[minmax(0,1fr)] transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none",
        expanded ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
        className,
      )}
    >
      {/* Clip only while moving or shut, so focus rings inside are not cut off once open. */}
      <div className={cn("min-h-0 min-w-0", !settled && "overflow-hidden", innerClassName)}>{children}</div>
    </div>
  );
}
