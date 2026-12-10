import { describe, expect, it } from "vitest";
import { highlightParts, queryPattern } from "@/features/file-explorer/lib/highlight";

const plain = { case_sensitive: false, whole_word: false, regex: false };

describe("highlightParts", () => {
  it("marks every match, ignoring case by default", () => {
    expect(highlightParts("Alpha beta alpha", "alpha", plain)).toEqual([
      { text: "Alpha", hit: true },
      { text: " beta ", hit: false },
      { text: "alpha", hit: true },
    ]);
  });

  it("takes regex characters literally in plain mode", () => {
    expect(highlightParts("a.b axb", "a.b", plain).filter((p) => p.hit).map((p) => p.text)).toEqual(["a.b"]);
    expect(highlightParts("f(x) [y]", "(x)", plain)[1]).toEqual({ text: "(x)", hit: true });
  });

  it("honours case, whole word and regex", () => {
    expect(highlightParts("Alpha alpha", "alpha", { ...plain, case_sensitive: true }).filter((p) => p.hit)).toHaveLength(1);
    expect(highlightParts("alphabet alpha", "alpha", { ...plain, whole_word: true }).filter((p) => p.hit)).toHaveLength(1);
    expect(highlightParts("b1 b22", "b\\d+", { ...plain, regex: true }).filter((p) => p.hit).map((p) => p.text)).toEqual(["b1", "b22"]);
  });

  it("knows non-ASCII letters when matching whole words", () => {
    const word = { ...plain, whole_word: true };
    expect(highlightParts("wörld wörlds", "wörld", word).filter((p) => p.hit)).toHaveLength(1);
    // `$x` after a space is a word of its own; after a letter (b$x) it is not.
    expect(highlightParts("a $x b$x", "$x", word).filter((p) => p.hit)).toHaveLength(1);
    expect(highlightParts("héllo", "llo", word).filter((p) => p.hit)).toHaveLength(0);
  });

  it("skips highlighting a regex that repeats a repeated group", () => {
    expect(highlightParts("aaaaaaaaaaaaaaaaaaaaaaaaaaaa!", "(a+)+b", { ...plain, regex: true })).toEqual([
      { text: "aaaaaaaaaaaaaaaaaaaaaaaaaaaa!", hit: false },
    ]);
    expect(queryPattern("(a+)+", { ...plain, regex: true })).toBeNull();
    expect(queryPattern("(ab)+", { ...plain, regex: true })).not.toBeNull();
    expect(queryPattern("ab+c", { ...plain, regex: true })).not.toBeNull();
  });

  it("returns the text as is for an empty or invalid query", () => {
    expect(highlightParts("abc", "", plain)).toEqual([{ text: "abc", hit: false }]);
    expect(highlightParts("a(b", "(", { ...plain, regex: true })).toEqual([{ text: "a(b", hit: false }]);
    expect(queryPattern("(", { ...plain, regex: true })).toBeNull();
  });

  it("ignores matches of nothing", () => {
    expect(highlightParts("bbb", "a*", { ...plain, regex: true })).toEqual([{ text: "bbb", hit: false }]);
  });
});
