import { useEffect, useState } from "react";
import { listEncodings, type EncodingInfo } from "@/entities/file";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/shared/ui/select";

// Same list the backend serves; used until it answers and if the call fails.
const FALLBACK: EncodingInfo[] = [
  { name: "UTF-8", label: "UTF-8" },
  { name: "Shift_JIS", label: "Japanese (Shift JIS)" },
  { name: "EUC-JP", label: "Japanese (EUC-JP)" },
];

let cached: Promise<EncodingInfo[]> | null = null;
const encodings = () => (cached ??= listEncodings().catch(() => FALLBACK));

/** Picks the encoding to reopen the file with. */
export function EncodingSelect({
  value,
  detected,
  onChange,
}: {
  value: string | undefined;
  detected: boolean;
  onChange: (encoding: string) => void;
}) {
  const [items, setItems] = useState<EncodingInfo[]>(FALLBACK);
  useEffect(() => {
    let live = true;
    void encodings().then((list) => live && setItems(list));
    return () => {
      live = false;
    };
  }, []);

  return (
    <Select
      value={value ?? null}
      items={items.map((e) => ({ value: e.name, label: e.label }))}
      onValueChange={(next) => next && next !== value && onChange(next)}
    >
      <SelectTrigger
        size="sm"
        aria-label="Reopen with encoding"
        title={detected ? "Encoding was detected. Pick another to reopen the file with it." : "Reopen the file with another encoding"}
        className="min-w-28 font-mono text-[0.75rem]"
      >
        <SelectValue placeholder="Encoding">{(v: string | null) => v ?? "Encoding"}</SelectValue>
      </SelectTrigger>
      <SelectContent align="end" alignItemWithTrigger={false} className="min-w-72">
        {items.map((e) => (
          <SelectItem key={e.name} value={e.name} className="pr-8">
            <span className="font-mono text-[0.75rem]">{e.name}</span>
            <span className="ml-2 text-dim">{e.label}</span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
