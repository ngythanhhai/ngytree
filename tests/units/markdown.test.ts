import { describe, expect, it } from "vitest";
import { markdownPreview, parseInline, parseMarkdown } from "@/shared/lib/markdown";

describe("parseInline", () => {
  it("reads code, bold, italic and links", () => {
    expect(parseInline("Run `pnpm test` **now**, *then* see [docs](https://x.dev).")).toEqual([
      { kind: "text", text: "Run " },
      { kind: "code", text: "pnpm test" },
      { kind: "text", text: " " },
      { kind: "strong", children: [{ kind: "text", text: "now" }] },
      { kind: "text", text: ", " },
      { kind: "em", children: [{ kind: "text", text: "then" }] },
      { kind: "text", text: " see " },
      { kind: "link", text: "docs", href: "https://x.dev" },
      { kind: "text", text: "." },
    ]);
  });

  it("leaves stray marks and globs as text", () => {
    expect(parseInline("a * b and src/**/x.ts")).toEqual([{ kind: "text", text: "a * b and src/**/x.ts" }]);
  });
});

describe("parseMarkdown", () => {
  it("splits fenced code, headings, lists and paragraphs", () => {
    const blocks = parseMarkdown(
      ["## Steps", "", "1. Build", "2. Test", "   with care", "", "```sh", "./scripts/check.sh", "```", "Done."].join("\n"),
    );
    expect(blocks.map((b) => b.kind)).toEqual(["heading", "list", "code", "paragraph"]);
    expect(blocks[1]).toMatchObject({ kind: "list", ordered: true });
    expect(blocks[1].kind === "list" && blocks[1].items[1]).toEqual([{ kind: "text", text: "Test\nwith care" }]);
    expect(blocks[2]).toEqual({ kind: "code", lang: "sh", text: "./scripts/check.sh" });
  });

  it("keeps an unclosed fence as code to the end", () => {
    expect(parseMarkdown("```\nline 1\nline 2")).toEqual([{ kind: "code", lang: "", text: "line 1\nline 2" }]);
  });

  it("reads tables, quotes and rules", () => {
    const blocks = parseMarkdown("| a | b |\n|---|---|\n| 1 | `x\\|y` |\n\n> note\n\n---");
    expect(blocks.map((b) => b.kind)).toEqual(["table", "quote", "rule"]);
    const table = blocks[0];
    expect(table.kind === "table" && table.rows[0][1]).toEqual([{ kind: "code", text: "x|y" }]);
  });
});

describe("markdownPreview", () => {
  it("flattens Markdown to one line", () => {
    expect(markdownPreview("## Title\n\n- **one** `two`\n```js\nhidden()\n```\n[link](http://a)")).toBe(
      "Title one two [code] link",
    );
  });
});
