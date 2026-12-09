import { FileIcon, TerminalSquareIcon } from "lucide-react";
import { useDocs, useSelection } from "@/entities/file";
import type { Repo } from "@/entities/repo";
import { basename, cn } from "@/shared/lib";

export type Tab = "terminal" | "file";

export function CenterTabs({ repo, tab, onChange }: { repo: Repo; tab: Tab; onChange: (tab: Tab) => void }) {
  const path = useSelection((s) => s.byRoot[repo.path]?.path);
  const dirty = useDocs((s) => (path ? s.docs[path]?.dirty : false));

  const items: { id: Tab; label: string; hint: string; icon: typeof FileIcon }[] = [
    { id: "terminal", label: "Terminal", hint: "⌘1", icon: TerminalSquareIcon },
    { id: "file", label: path ? basename(path) : "File", hint: "⌘2", icon: FileIcon },
  ];

  return (
    <div role="tablist" aria-label="View" className="flex h-9 shrink-0 items-end gap-0.5 border-b bg-panel px-2">
      {items.map(({ id, label, hint, icon: Icon }) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={tab === id}
          title={`${label} (${hint})`}
          onClick={() => onChange(id)}
          className={cn(
            "relative flex h-8 max-w-64 items-center gap-2 rounded-t-md px-3",
            tab === id ? "bg-background text-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Icon className="size-3.5 shrink-0" />
          <span className="truncate">{label}</span>
          {id === "file" && dirty && <span className="size-1.5 shrink-0 rounded-full bg-modified" title="Unsaved changes" />}
          {tab === id && <span className="absolute inset-x-0 top-0 h-0.5 rounded-full bg-repo" />}
        </button>
      ))}
    </div>
  );
}
