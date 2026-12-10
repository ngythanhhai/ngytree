import type { ComponentType } from "react";
import { useAppearance } from "@/shared/config";
import { cn } from "@/shared/lib";

/**
 * The content of a tab-like menu entry: its name, or its icon alone when the
 * setting says so. The button around it must carry the name as `title` and
 * `aria-label`, since the icon alone does not say it.
 */
export function MenuLabel({
  icon: Icon,
  label,
  showBoth = false,
  className,
}: {
  icon: ComponentType<{ className?: string }>;
  label: string;
  /** Keep the icon next to the name in text mode too. */
  showBoth?: boolean;
  className?: string;
}) {
  const icons = useAppearance((s) => s.menuLabels === "icons");
  if (icons) return <Icon className={cn("size-3.5", className)} />;
  return (
    <>
      {showBoth && <Icon className={cn("size-3.5", className)} />}
      {label}
    </>
  );
}
