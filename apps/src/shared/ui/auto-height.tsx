import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/shared/lib/utils";

/**
 * Follows its content's height with a short transition, so content that grows
 * or shrinks (a placeholder replaced by the real list, a new message) moves
 * smoothly instead of jumping.
 */
export function AutoHeight({ children, className }: { children: ReactNode; className?: string }) {
  const inner = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | undefined>(undefined);

  useLayoutEffect(() => {
    const el = inner.current;
    if (!el) return;
    setHeight(el.offsetHeight);
    const observer = new ResizeObserver(() => setHeight(el.offsetHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      style={{ height }}
      className={cn("overflow-hidden transition-[height] duration-300 ease-out motion-reduce:transition-none", className)}
    >
      <div ref={inner} className="flow-root">
        {children}
      </div>
    </div>
  );
}
