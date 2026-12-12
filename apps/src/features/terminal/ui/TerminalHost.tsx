import { useEffect, useRef } from "react";
import { PlusIcon, TerminalSquareIcon } from "lucide-react";
import { useDragTerminal } from "@/entities/file";
import { NewSessionMenu, panesOf, useLinkMenu, useSessions } from "@/entities/session";
import type { Repo } from "@/entities/repo";
import { Button } from "@/shared/ui/button";
import { useFileDrop } from "../model/useFileDrop";
import { LinkMenu } from "./LinkMenu";
import { TerminalView, type Place } from "./TerminalView";

/**
 * Keeps one terminal view per session, across all repos, and shows the active
 * repo's active session, or two side by side when its view is split. Hidden
 * ones stay mounted so output keeps flowing, and a layout change moves views
 * instead of remounting them.
 */
export function TerminalHost({
  repo,
  visible,
  onFilesDropped,
}: {
  repo: Repo | null;
  visible: boolean;
  /** Files dropped on a terminal, after their paths were typed into it. */
  onFilesDropped?: (paths: string[]) => void;
}) {
  const sessions = useSessions((s) => s.sessions);
  const activeId = useSessions((s) => (repo ? s.activeByRepo[repo.id] : undefined));
  const split = useSessions((s) => (repo ? s.splitByRepo[repo.id] : undefined));
  const hasActive = sessions.some((s) => s.id === activeId);
  const panes = panesOf(activeId, split);
  const hostRef = useRef<HTMLDivElement>(null);
  const fileDropTarget = useFileDrop(visible && repo ? repo.id : null, onFilesDropped);
  const treeDragTarget = useDragTerminal((s) => s.id);
  const dropTarget = fileDropTarget ?? treeDragTarget;

  const placeOf = (id: number): Place => {
    if (!visible || !repo) return { kind: "hidden" };
    if (!split) return id === activeId ? { kind: "full" } : { kind: "hidden" };
    if (id === panes.left) return { kind: "left", ratio: panes.ratio };
    if (id === panes.right) return { kind: "right", ratio: panes.ratio };
    return { kind: "hidden" };
  };

  // The link menu points at a spot in the terminal it was opened in: it goes when that terminal is
  // hidden or closed, or moves (a split, or back to one pane).
  const menuId = useLinkMenu((s) => s.menu?.id);
  const menuPlace = menuId === undefined ? undefined : placeOf(menuId).kind;
  const openedAs = useRef<Place["kind"]>(undefined);
  useEffect(() => {
    if (menuPlace === undefined) {
      openedAs.current = undefined;
    } else if (menuPlace === "hidden" || (openedAs.current && openedAs.current !== menuPlace)) {
      openedAs.current = undefined;
      useLinkMenu.getState().close();
    } else {
      openedAs.current = menuPlace;
    }
  }, [menuId, menuPlace]);

  const startDrag = (e: React.PointerEvent<HTMLElement>) => {
    const host = hostRef.current;
    if (!host || !repo) return;
    e.preventDefault();
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    const rect = host.getBoundingClientRect();
    // At most one layout change per frame.
    let frame = 0;
    let x = e.clientX;
    const move = (ev: PointerEvent) => {
      x = ev.clientX;
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        useSessions.getState().setSplitRatio(repo.id, (x - rect.left) / rect.width);
      });
    };
    const end = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", end);
      target.removeEventListener("pointercancel", end);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", end);
    target.addEventListener("pointercancel", end);
  };

  return (
    <div ref={hostRef} className="absolute inset-0 bg-background">
      {sessions.map((s) => (
        <TerminalView
          key={s.id}
          id={s.id}
          place={placeOf(s.id)}
          focused={s.id === activeId}
          dropping={s.id === dropTarget}
          onFocusPane={() => repo && useSessions.getState().setActive(repo.id, s.id)}
        />
      ))}
      {visible && repo && split && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize terminal panes"
          aria-valuenow={Math.round(panes.ratio * 100)}
          aria-valuemin={20}
          aria-valuemax={80}
          tabIndex={0}
          onPointerDown={startDrag}
          onDoubleClick={() => useSessions.getState().setSplitRatio(repo.id, 0.5)}
          onKeyDown={(e) => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            e.preventDefault();
            useSessions.getState().setSplitRatio(repo.id, panes.ratio + (e.key === "ArrowLeft" ? -0.05 : 0.05));
          }}
          className="group absolute inset-y-0 z-20 -ml-[3px] w-1.5 cursor-col-resize touch-none outline-none"
          style={{ left: `${panes.ratio * 100}%` }}
        >
          <div className="mx-auto h-full w-px bg-border transition-colors group-hover:bg-primary/60 group-focus-visible:bg-primary group-active:bg-primary" />
        </div>
      )}
      <LinkMenu />
      {repo && !hasActive && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-muted-foreground">
          <TerminalSquareIcon className="size-8 text-dim" />
          <p>No terminal in {repo.name}</p>
          <NewSessionMenu
            repo={repo}
            trigger={
              <Button size="sm">
                <PlusIcon /> New terminal
              </Button>
            }
          />
        </div>
      )}
    </div>
  );
}
