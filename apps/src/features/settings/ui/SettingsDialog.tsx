import { useMemo, useState, type ReactNode } from "react";
import { CheckIcon, MinusIcon, PlusIcon, RotateCcwIcon } from "lucide-react";
import {
  CODE_FONTS,
  CODE_SIZE,
  customFont,
  fontById,
  isInstalled,
  PALETTES,
  UI_FONTS,
  UI_SIZE,
  useAppearance,
  type FontChoice,
  type MenuLabels,
  type Palette,
} from "@/shared/config";
import { cn } from "@/shared/lib";
import { Button } from "@/shared/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/shared/ui/dialog";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/shared/ui/select";

const OTHER = "__other__";

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2.5 border-t px-5 py-4 first:border-t-0">
      <div>
        <h3 className="font-medium text-foreground">{title}</h3>
        {hint && <p className="mt-0.5 text-[0.75rem] text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

/** A small swatch that paints the palette's panel, background and text. */
function Swatch({ palette, selected, onPick }: { palette: Palette; selected: boolean; onPick: () => void }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onPick}
      className={cn(
        "group flex flex-col gap-1.5 rounded-lg p-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
        selected ? "bg-accent" : "hover:bg-accent/50",
      )}
    >
      <span
        className={cn("flex h-14 overflow-hidden rounded-md ring-1", selected ? "ring-primary" : "ring-foreground/10")}
        style={{ background: palette.background }}
      >
        <span className="w-1/4 border-r" style={{ background: palette.panel, borderColor: palette.border }} />
        <span className="flex flex-1 flex-col gap-1 p-2">
          <span className="h-1 w-3/4 rounded-full" style={{ background: palette.foreground }} />
          <span className="h-1 w-1/2 rounded-full" style={{ background: palette.mutedForeground }} />
          <span className="h-1 w-2/3 rounded-full" style={{ background: palette.dim }} />
        </span>
      </span>
      <span className="flex items-center gap-1 px-0.5 text-[0.75rem]">
        {palette.name}
        {selected && <CheckIcon className="size-3 text-primary" />}
      </span>
    </button>
  );
}

const MENU_LABELS: { id: MenuLabels; name: string }[] = [
  { id: "text", name: "Text" },
  { id: "icons", name: "Icons" },
];

function SizeStepper({
  value,
  range,
  label,
  onChange,
}: {
  value: number;
  range: { min: number; max: number };
  label: string;
  onChange: (next: number) => void;
}) {
  return (
    <div className="flex h-8 shrink-0 items-center rounded-lg border border-input" role="group" aria-label={label}>
      <button
        type="button"
        aria-label={`Smaller ${label.toLowerCase()}`}
        disabled={value <= range.min}
        onClick={() => onChange(value - 1)}
        className="grid h-full w-7 place-items-center rounded-l-lg text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 disabled:opacity-40"
      >
        <MinusIcon className="size-3.5" />
      </button>
      <span className="w-12 text-center tabular-nums" aria-live="polite">
        {value} px
      </span>
      <button
        type="button"
        aria-label={`Larger ${label.toLowerCase()}`}
        disabled={value >= range.max}
        onClick={() => onChange(value + 1)}
        className="grid h-full w-7 place-items-center rounded-r-lg text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 disabled:opacity-40"
      >
        <PlusIcon className="size-3.5" />
      </button>
    </div>
  );
}

/**
 * A font picker. It lists the fonts this machine has, each in its own face, and
 * "Other font" for any installed font typed by name.
 */
function FontPicker({
  kind,
  fonts,
  value,
  label,
  onChange,
}: {
  kind: "ui" | "code";
  fonts: readonly FontChoice[];
  value: string;
  label: string;
  onChange: (id: string) => void;
}) {
  const current = fontById(value, kind);
  const isCustom = value.startsWith("custom:");
  const [typing, setTyping] = useState(isCustom);
  const [draft, setDraft] = useState(isCustom ? current.name : "");
  const available = useMemo(() => fonts.filter(isInstalled), [fonts]);
  const missing = draft.trim() !== "" && !isInstalled(customFont(draft, kind));

  const items = [
    ...available.map((f) => ({ value: f.id, label: f.name })),
    ...(isCustom ? [{ value, label: current.name }] : []),
    { value: OTHER, label: "Other font…" },
  ];

  const commit = () => {
    const name = draft.trim();
    if (name) onChange(customFont(name, kind).id);
  };

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
      <Select
        value={typing && !isCustom ? OTHER : value}
        items={items}
        onValueChange={(next) => {
          if (next === OTHER) {
            setTyping(true);
            return;
          }
          if (typeof next === "string") {
            setTyping(next.startsWith("custom:"));
            onChange(next);
          }
        }}
      >
        <SelectTrigger aria-label={label} className="w-full">
          <SelectValue style={{ fontFamily: current.family }} />
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false} className="max-h-72">
          {available.map((f) => (
            <SelectItem key={f.id} value={f.id}>
              <span style={{ fontFamily: f.family }}>{f.name}</span>
              {f.bundled && f.id !== "system" && <span className="text-[0.6875rem] text-dim">built in</span>}
            </SelectItem>
          ))}
          {isCustom && (
            <SelectItem value={value}>
              <span style={{ fontFamily: current.family }}>{current.name}</span>
            </SelectItem>
          )}
          <SelectSeparator />
          <SelectItem value={OTHER}>Other font…</SelectItem>
        </SelectContent>
      </Select>
      {typing && (
        <div className="flex flex-col gap-1">
          <input
            value={draft}
            autoFocus={!isCustom}
            spellCheck={false}
            placeholder="Font name, as installed (e.g. Fira Code)"
            aria-label={`${label}: font name`}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => e.key === "Enter" && commit()}
            className="h-8 rounded-lg border border-input bg-input/30 px-2.5 outline-none select-text placeholder:text-dim focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          />
          {missing && (
            <p className="text-[0.75rem] text-modified">This Mac has no font named “{draft.trim()}”, so the default shows instead.</p>
          )}
        </div>
      )}
    </div>
  );
}

/** Fonts, text sizes and background colours. Changes apply as they are made. */
export function SettingsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const a = useAppearance();
  const code = fontById(a.codeFont, "code");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(560px,calc(100vw-48px))]">
        <header className="flex h-12 shrink-0 items-center justify-between border-b pr-2.5 pl-5">
          <DialogTitle>Settings</DialogTitle>
          <DialogClose />
        </header>

        <div className="min-h-0 overflow-y-auto">
          <Section title="Background" hint="Colours for the panels, terminals and editor.">
            <div role="radiogroup" aria-label="Background" className="grid grid-cols-3 gap-1.5">
              {PALETTES.map((p) => (
                <Swatch key={p.id} palette={p} selected={a.palette === p.id} onPick={() => a.set({ palette: p.id })} />
              ))}
            </div>
          </Section>

          <Section title="Menu labels" hint="Tabs such as Files and Changes show their name, or only an icon.">
            <div role="radiogroup" aria-label="Menu labels" className="flex h-8 w-fit rounded-lg border border-input p-0.5">
              {MENU_LABELS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  aria-checked={a.menuLabels === m.id}
                  onClick={() => a.set({ menuLabels: m.id })}
                  className={cn(
                    "rounded-md px-3 text-[0.8125rem] outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                    a.menuLabels === m.id ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {m.name}
                </button>
              ))}
            </div>
          </Section>

          <Section title="Interface text" hint="Menus, lists, tabs. The size scales the whole interface.">
            <div className="flex items-start gap-2">
              {/* Remount per value, so a font typed by name shows its own field state. */}
              <FontPicker
                key={a.uiFont}
                kind="ui"
                fonts={UI_FONTS}
                value={a.uiFont}
                label="Interface font"
                onChange={(id) => a.set({ uiFont: id })}
              />
              <SizeStepper value={a.uiSize} range={UI_SIZE} label="Interface text size" onChange={(n) => a.set({ uiSize: n })} />
            </div>
          </Section>

          <Section title="Code text" hint="Terminals and the editor.">
            <div className="flex items-start gap-2">
              <FontPicker
                key={a.codeFont}
                kind="code"
                fonts={CODE_FONTS}
                value={a.codeFont}
                label="Code font"
                onChange={(id) => a.set({ codeFont: id })}
              />
              <SizeStepper value={a.codeSize} range={CODE_SIZE} label="Code text size" onChange={(n) => a.set({ codeSize: n })} />
            </div>
            <pre
              aria-hidden
              className="overflow-hidden rounded-lg border bg-background px-3 py-2.5 text-foreground"
              style={{ fontFamily: code.family, fontSize: a.codeSize, lineHeight: 1.54 }}
            >
              <span className="text-primary">fn</span> main() {"{"} println!(<span className="text-added">"0O 1lI {"{}"}"</span>, 42); {"}"}
              {"\n"}
              <span className="text-dim">$</span> git status --short
            </pre>
          </Section>
        </div>

        <footer className="flex h-12 shrink-0 items-center border-t px-3">
          <Button variant="ghost" size="sm" onClick={a.reset}>
            <RotateCcwIcon /> Reset to defaults
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
