import { beforeEach, describe, expect, it } from "vitest";
import { openLinkMenu } from "@/entities/session/lib/terminals";
import { useLinkMenu } from "@/entities/session/model/link-menu";

const click = { clientX: 40, clientY: 60 };

beforeEach(() => useLinkMenu.setState({ menu: null }));

describe("clicking a link in a terminal", () => {
  it("offers the choice with Cmd or Ctrl held, where the click was", () => {
    openLinkMenu(3, { ...click, metaKey: true, ctrlKey: false }, "https://example.com/a");
    expect(useLinkMenu.getState().menu).toEqual({ id: 3, uri: "https://example.com/a", x: 40, y: 60 });
    useLinkMenu.getState().close();
    openLinkMenu(3, { ...click, metaKey: false, ctrlKey: true }, "https://example.com/b");
    expect(useLinkMenu.getState().menu?.uri).toBe("https://example.com/b");
  });

  it("does nothing on a plain click, which selects text or focuses the terminal", () => {
    openLinkMenu(3, { ...click, metaKey: false, ctrlKey: false }, "https://example.com/a");
    expect(useLinkMenu.getState().menu).toBeNull();
  });

  it("moves to the newest link, and closes", () => {
    openLinkMenu(1, { ...click, metaKey: true, ctrlKey: false }, "https://a.test");
    openLinkMenu(2, { clientX: 5, clientY: 6, metaKey: true, ctrlKey: false }, "https://b.test");
    expect(useLinkMenu.getState().menu).toEqual({ id: 2, uri: "https://b.test", x: 5, y: 6 });
    useLinkMenu.getState().close();
    expect(useLinkMenu.getState().menu).toBeNull();
  });
});
