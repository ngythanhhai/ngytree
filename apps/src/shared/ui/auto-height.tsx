import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/shared/lib/utils";
import { slideDuration, SLIDE_EASE } from "./motion";

/**
 * Follows its content's height with a transition, so content that grows or
 * shrinks (a placeholder replaced by the real list, a new message) moves
 * smoothly instead of jumping. Bigger changes take a little longer.
 */
export function AutoHeight({ children, className }: { children: ReactNode; className?: string }) {
  const inner = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ height: number; ms: number } | null>(null);

  useLayoutEffect(() => {
    const el = inner.current;
    if (!el) return;
    const measure = () =>
      setBox((prev) => {
        const height = el.offsetHeight;
        if (prev?.height === height) return prev;
        return { height, ms: prev ? slideDuration(height - prev.height) : 0 };
      });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      style={box ? { height: box.height, transitionDuration: `${box.ms}ms`, transitionTimingFunction: SLIDE_EASE } : undefined}
      className={cn("overflow-hidden transition-[height] motion-reduce:transition-none", className)}
    >
      <div ref={inner} className="flow-root">
        {children}
      </div>
    </div>
  );
}
