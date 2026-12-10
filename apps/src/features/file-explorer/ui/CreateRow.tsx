import { useEffect, useRef, useState } from "react";
import { FileIcon, FolderIcon } from "lucide-react";
import type { EntryKind } from "@/entities/file";
import { errorMessage } from "@/shared/api";

/**
 * The inline name row: names a new file or folder, or with `initial` renames
 * one. Enter confirms, Escape or leaving cancels.
 */
export function CreateRow({
  depth,
  kind,
  initial,
  onSubmit,
  onCancel,
}: {
  depth: number;
  kind: EntryKind;
  /** The current name, when renaming. */
  initial?: string;
  onSubmit: (name: string) => Promise<unknown>;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initial ?? "");
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.focus();
    // Renaming a file selects its name without the extension, like Finder.
    if (initial) {
      const dot = initial.lastIndexOf(".");
      el.setSelectionRange(0, kind === "file" && dot > 0 ? dot : initial.length);
    }
  }, [initial, kind]);

  const submit = async () => {
    if (busy.current) return;
    if (!value.trim() || value.trim() === initial) return onCancel();
    busy.current = true;
    try {
      await onSubmit(value);
    } catch (e) {
      setError(errorMessage(e));
      input.current?.focus();
    } finally {
      busy.current = false;
    }
  };

  const Icon = kind === "dir" ? FolderIcon : FileIcon;
  return (
    <div className="px-1.5">
      <div
        className="flex h-6 items-center gap-1.5 rounded-sm bg-accent/60 pr-2"
        style={{ paddingLeft: 6 + depth * 12 + 16 }}
      >
        <Icon className="size-3.5 shrink-0 text-muted-foreground" />
        <input
          ref={input}
          value={value}
          spellCheck={false}
          autoComplete="off"
          aria-label={initial ? `New name for ${initial}` : kind === "dir" ? "New folder name" : "New file name"}
          aria-invalid={error !== null}
          placeholder={kind === "dir" ? "folder name" : "file name"}
          onChange={(e) => {
            setValue(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => {
            // Enter that confirms an IME candidate (Japanese, Chinese, Korean) must not submit.
            if (e.key === "Enter" && !e.nativeEvent.isComposing) void submit();
            if (e.key === "Escape") onCancel();
          }}
          onBlur={() => !busy.current && !error && onCancel()}
          className="min-w-0 flex-1 bg-transparent text-[0.78125rem] text-foreground outline-none select-text placeholder:text-dim"
        />
      </div>
      {error && (
        <p className="mt-0.5 rounded-sm bg-destructive/10 px-2 py-1 text-[0.71875rem] text-destructive select-text" style={{ marginLeft: depth * 12 + 16 }}>
          {error}
        </p>
      )}
    </div>
  );
}
