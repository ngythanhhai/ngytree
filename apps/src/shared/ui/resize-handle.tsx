import { cn } from "@/shared/lib/utils";

/** A thin draggable divider placed on the edge of a resizable panel. */
export function ResizeHandle({
  onPointerDown,
  className,
}: {
  onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
  className?: string;
}) {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      onPointerDown={onPointerDown}
      className={cn(
        "group absolute inset-y-0 z-20 w-1.5 cursor-col-resize touch-none",
        className,
      )}
    >
      <div className="mx-auto h-full w-px bg-transparent transition-colors group-hover:bg-primary/60 group-active:bg-primary" />
    </div>
  );
}
