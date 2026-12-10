import { describe, expect, it } from "vitest";
import { pastePaths, shellQuote } from "@/shared/lib/shell-path";

describe("shellQuote", () => {
  it("leaves a plain path bare", () => {
    expect(shellQuote("/Users/me/work/app")).toBe("/Users/me/work/app");
    expect(shellQuote("/tmp/a-b_c.d,e:f@g%h+i=j")).toBe("/tmp/a-b_c.d,e:f@g%h+i=j");
  });

  it("keeps letters of any script bare", () => {
    expect(shellQuote("/Users/hải/Tài liệu".replace(" ", "_"))).toBe("/Users/hải/Tài_liệu");
  });

  it("quotes spaces and shell characters", () => {
    expect(shellQuote("/Users/me/My Project")).toBe("'/Users/me/My Project'");
    expect(shellQuote("/tmp/a&b;c|d")).toBe("'/tmp/a&b;c|d'");
    expect(shellQuote("/tmp/$HOME `x` (y)")).toBe("'/tmp/$HOME `x` (y)'");
    expect(shellQuote("~/notes")).toBe("'~/notes'");
    expect(shellQuote("/tmp/*.txt")).toBe("'/tmp/*.txt'");
  });

  it("escapes a single quote inside a quoted path", () => {
    expect(shellQuote("/tmp/it's here")).toBe("'/tmp/it'\\''s here'");
  });

  it("escapes control characters so none reaches the terminal raw", () => {
    expect(shellQuote("/tmp/a\nb")).toBe("$'/tmp/a\\x0ab'");
    expect(shellQuote("/tmp/x\x1b[201~\x03")).toBe("$'/tmp/x\\x1b[201~\\x03'");
    expect(shellQuote("/tmp/it's\ta\\b")).toBe("$'/tmp/it\\'s\\x09a\\\\b'");
    expect(pastePaths(["/tmp/x\x1b[201~"])).not.toMatch(/\x1b/);
  });
});

describe("pastePaths", () => {
  it("joins paths with spaces and ends with one, ready for the next word", () => {
    expect(pastePaths(["/a/b", "/c d"])).toBe("/a/b '/c d' ");
  });

  it("is empty for no paths", () => {
    expect(pastePaths([])).toBe("");
  });
});
