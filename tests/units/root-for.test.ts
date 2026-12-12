import { describe, expect, it } from "vitest";
import { rootFor } from "@/entities/file/model/paths";

describe("rootFor", () => {
  it("is the repo for a file inside it", () => {
    expect(rootFor("/work/app", "/work/app/src/a.ts")).toBe("/work/app");
  });

  it("is the file's own folder for a file outside the repo", () => {
    expect(rootFor("/work/app", "/Users/me/Downloads/log.txt")).toBe("/Users/me/Downloads");
  });

  it("does not take a sibling folder with the same prefix for the repo", () => {
    expect(rootFor("/work/app", "/work/app-old/a.ts")).toBe("/work/app-old");
  });

  it("is the filesystem root for a file directly in it", () => {
    expect(rootFor("/work/app", "/a.txt")).toBe("/");
  });
});
