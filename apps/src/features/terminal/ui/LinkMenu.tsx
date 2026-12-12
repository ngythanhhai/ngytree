import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CopyIcon, ExternalLinkIcon } from "lucide-react";
import { getTerminal, useLinkMenu, type LinkMenuTarget } from "@/entities/session";
import { errorMessage, openUrl } from "@/shared/api";
import { copyText, toast } from "@/shared/lib";
import { menuPosition } from "../model/menu-position";

const ITEM =
  "flex w-full cursor-default items-center gap-2 rounded-md px-1.5 py-1 text-left text-[0.78125rem] outline-hidden select-none hover:bg-accent focus-visible:bg-accent";

function Menu({ menu }: { menu: LinkMenuTarget }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const close = useLinkMenu((s) => s.close);

  const finish = () => {
    close();
    // The terminal had the keyboard before the click; give it back.
    getTerminal(menu.id)?.term.focus();
  };

  // Measured while hidden, then placed under the pointer inside the window.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Not getBoundingClientRect: it is scaled by the opening animation, which starts at 95%.
    const size = { width: el.offsetWidth, height: el.offsetHeight };
    setPos(menuPosition(menu.x, menu.y, size, { width: window.innerWidth, height: window.innerHeight }));
  }, [menu]);

  // A hidden element cannot take focus, so the keyboard moves in once it is placed and shown.
  useEffect(() => {
    if (pos) ref.current?.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
  }, [pos]);

  useEffect(() => {
    const away = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      close();
      getTerminal(menu.id)?.term.focus();
    };
    // Scrolling or resizing moves the link away from where the menu points.
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("wheel", close, { passive: true, capture: true });
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    document.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointerdown", away, true);
      window.removeEventListener("wheel", close, { capture: true });
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
      document.removeEventListener("keydown", key, true);
    };
  }, [close, menu.id]);

  const move = (e: React.KeyboardEvent) => {
    const keys = ["ArrowDown", "ArrowUp", "Home", "End"];
    if (!keys.includes(e.key)) return;
    e.preventDefault();
    const items = [...(ref.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : (at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    items[next]?.focus();
  };

  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label="Link"
      onKeyDown={move}
      style={pos ?? { left: menu.x, top: menu.y, visibility: "hidden" }}
      className="fixed z-50 w-max max-w-80 min-w-44 rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10 duration-100 outline-none animate-in fade-in-0 zoom-in-95 motion-reduce:animate-none"
    >
      <div title={menu.uri} className="truncate px-1.5 pt-0.5 pb-1 text-[0.6875rem] text-dim">
        {menu.uri}
      </div>
      <div className="mb-1 h-px bg-border" />
      <button
        type="button"
        role="menuitem"
        className={ITEM}
        onClick={() => {
          openUrl(menu.uri).catch((e) => toast.error(`Could not open the link: ${errorMessage(e)}`));
          finish();
        }}
      >
        <ExternalLinkIcon className="size-3.5 text-muted-foreground" />
        Open in browser
      </button>
      <button
        type="button"
        role="menuitem"
        className={ITEM}
        onClick={() => {
          void copyText(menu.uri).then((ok) => (ok ? toast.info("Link copied") : toast.error("Could not copy to the clipboard")));
          finish();
        }}
      >
        <CopyIcon className="size-3.5 text-muted-foreground" />
        Copy link
      </button>
    </div>,
    document.body,
  );
}

/**
 * The choice offered when a link in a terminal is Cmd/Ctrl-clicked: open it in the
 * browser, or copy it. It sits under the pointer and closes on a click elsewhere,
 * Escape, scrolling or resizing.
 */
export function LinkMenu() {
  const menu = useLinkMenu((s) => s.menu);
  // A new click starts a new menu: it measures and places itself again.
  return menu ? <Menu key={`${menu.x},${menu.y},${menu.uri}`} menu={menu} /> : null;
}
