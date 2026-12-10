import { memo, useMemo } from "react";
import { openUrl } from "@/shared/api/shell";
import { parseMarkdown, type Block, type Inline } from "@/shared/lib/markdown";
import { cn } from "@/shared/lib/utils";
import { CopyButton } from "./copy-button";

export function CodeBlock({ code, lang }: { code: string; lang?: string }) {
  return (
    <div className="group/code relative my-2 overflow-hidden rounded-lg border bg-background">
      <div className="flex h-7 items-center justify-between border-b pr-1 pl-3">
        <span className="font-mono text-[0.6875rem] text-dim">{lang || "text"}</span>
        <CopyButton text={code} label="Copy code" />
      </div>
      <pre className="overflow-x-auto px-3 py-2 font-mono text-[0.75rem] leading-[1.6] text-foreground">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function InlineView({ nodes }: { nodes: Inline[] }) {
  return (
    <>
      {nodes.map((n, i) => {
        switch (n.kind) {
          case "text":
            return <span key={i}>{n.text}</span>;
          case "code":
            return (
              <code key={i} className="rounded bg-accent px-1 py-px font-mono text-[0.88em] text-foreground">
                {n.text}
              </code>
            );
          case "strong":
            return (
              <strong key={i} className="font-semibold text-foreground">
                <InlineView nodes={n.children} />
              </strong>
            );
          case "em":
            return (
              <em key={i}>
                <InlineView nodes={n.children} />
              </em>
            );
          case "link":
            return /^https?:\/\//.test(n.href) ? (
              <a
                key={i}
                href={n.href}
                onClick={(e) => {
                  e.preventDefault();
                  void openUrl(n.href).catch(() => {});
                }}
                className="text-primary underline-offset-2 hover:underline"
              >
                {n.text}
              </a>
            ) : (
              <span key={i}>{n.text}</span>
            );
        }
      })}
    </>
  );
}

function BlockView({ block }: { block: Block }) {
  switch (block.kind) {
    case "code":
      return <CodeBlock code={block.text} lang={block.lang} />;
    case "heading":
      return (
        <p className={cn("mt-3 mb-1 font-semibold text-foreground", block.level <= 2 ? "text-[0.875rem]" : "text-[0.8125rem]")}>
          <InlineView nodes={block.inline} />
        </p>
      );
    case "paragraph":
      return (
        <p className="my-1.5 whitespace-pre-wrap">
          <InlineView nodes={block.inline} />
        </p>
      );
    case "list": {
      const List = block.ordered ? "ol" : "ul";
      return (
        <List className={cn("my-1.5 space-y-0.5 pl-5", block.ordered ? "list-decimal" : "list-disc")}>
          {block.items.map((item, i) => (
            <li key={i} className="whitespace-pre-wrap marker:text-dim">
              <InlineView nodes={item} />
            </li>
          ))}
        </List>
      );
    }
    case "quote":
      return (
        <blockquote className="my-2 border-l-2 pl-3 text-muted-foreground">
          {block.blocks.map((b, i) => (
            <BlockView key={i} block={b} />
          ))}
        </blockquote>
      );
    case "table":
      return (
        <div className="my-2 overflow-x-auto rounded-lg border">
          <table className="w-full border-collapse text-[0.75rem]">
            <thead className="bg-accent/60">
              <tr>
                {block.head.map((c, i) => (
                  <th key={i} className="border-b px-2.5 py-1.5 text-left font-medium text-foreground">
                    <InlineView nodes={c} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, r) => (
                <tr key={r} className="border-b last:border-b-0">
                  {row.map((c, i) => (
                    <td key={i} className="px-2.5 py-1.5 align-top">
                      <InlineView nodes={c} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "rule":
      return <hr className="my-3 border-border" />;
  }
}

/** Renders chat Markdown as React elements; fenced code gets a copy button. */
export const Markdown = memo(function Markdown({ source, className }: { source: string; className?: string }) {
  const blocks = useMemo(() => parseMarkdown(source), [source]);
  return (
    <div className={cn("text-[0.8125rem] leading-[1.65] break-words text-foreground/90", className)}>
      {blocks.map((b, i) => (
        <BlockView key={i} block={b} />
      ))}
    </div>
  );
});
