import { create } from "zustand";
import { moveItem } from "@/shared/lib";
import { kindInfo, type SessionKind } from "./kinds";

export interface Session {
  /** Backend session id. */
  id: number;
  repoId: string;
  /** Number shown in the default name, counted per repo. */
  seq: number;
  /** What the session was started to run. */
  kind: SessionKind;
  /** Title the shell set through an escape sequence, if any. */
  title: string | null;
  status: "running" | "exited";
  exitCode: number | null;
  /** Output arrived while the session was not on screen. */
  unread: boolean;
}

/**
 * A repo's terminal view split in two panes. The focused pane shows the repo's
 * active session; `other` is the session in the other pane.
 */
export interface Split {
  other: number;
  /** Which side the other pane is on; the focused pane is on the opposite side. */
  otherSide: "left" | "right";
  /** Width of the left pane, as a share of the view. */
  ratio: number;
}

export const MIN_SPLIT_RATIO = 0.2;
export const MAX_SPLIT_RATIO = 0.8;

interface SessionsState {
  sessions: Session[];
  /** Per repo, the session shown: in the focused pane when the view is split. */
  activeByRepo: Record<string, number | undefined>;
  /** Per repo, the second pane, while the view is split. */
  splitByRepo: Record<string, Split | undefined>;
  /** Width of the left pane per repo, kept for the next split. */
  ratioByRepo: Record<string, number | undefined>;
  /** Sessions whose terminal is on screen right now. */
  visibleIds: readonly number[];
  /** Repos that already got their first session automatically. */
  autoStarted: Record<string, true | undefined>;
  add: (session: Session) => void;
  remove: (id: number) => void;
  patch: (id: number, change: Partial<Session>) => void;
  /** Shows `id` in the focused pane; the session already in the other pane just takes the focus. */
  setActive: (repoId: string, id: number) => void;
  /**
   * Splits the view: `id` opens in a new pane on the right and takes the focus;
   * `left` (by default the session shown) goes to the left pane.
   */
  split: (repoId: string, id: number, left?: number) => void;
  /** Back to one pane, showing the focused session. */
  unsplit: (repoId: string) => void;
  /** Focuses the pane on `side`. */
  focusPane: (repoId: string, side: "left" | "right") => void;
  setSplitRatio: (repoId: string, ratio: number) => void;
  /** Moves session `id` just before session `target`, or just after it with `after`. */
  move: (id: number, target: number, after: boolean) => void;
  markAutoStarted: (repoId: string) => void;
  clearAutoStarted: (repoId: string) => void;
  /** Marks `id` on screen or not. */
  setVisible: (id: number, visible: boolean) => void;
}

const clampRatio = (r: number) => Math.min(MAX_SPLIT_RATIO, Math.max(MIN_SPLIT_RATIO, r));
const without = <T,>(map: Record<string, T | undefined>, key: string) => {
  const { [key]: _gone, ...rest } = map;
  return rest;
};

export const useSessions = create<SessionsState>((set) => ({
  sessions: [],
  activeByRepo: {},
  splitByRepo: {},
  ratioByRepo: {},
  visibleIds: [],
  autoStarted: {},
  add: (session) =>
    set((s) => ({
      sessions: [...s.sessions, session],
      activeByRepo: { ...s.activeByRepo, [session.repoId]: session.id },
    })),
  remove: (id) =>
    set((s) => {
      const gone = s.sessions.find((x) => x.id === id);
      const sessions = s.sessions.filter((x) => x.id !== id);
      const activeByRepo = { ...s.activeByRepo };
      let splitByRepo = s.splitByRepo;
      const split = gone ? s.splitByRepo[gone.repoId] : undefined;
      if (gone && split && (split.other === id || activeByRepo[gone.repoId] === id)) {
        // A pane's session ended: the other pane fills the view.
        if (activeByRepo[gone.repoId] === id) activeByRepo[gone.repoId] = split.other;
        splitByRepo = without(s.splitByRepo, gone.repoId);
      } else if (gone && activeByRepo[gone.repoId] === id) {
        const rest = sessions.filter((x) => x.repoId === gone.repoId);
        const index = s.sessions.filter((x) => x.repoId === gone.repoId).findIndex((x) => x.id === id);
        activeByRepo[gone.repoId] = rest[Math.min(index, rest.length - 1)]?.id;
      }
      return { sessions, activeByRepo, splitByRepo, visibleIds: s.visibleIds.filter((v) => v !== id) };
    }),
  patch: (id, change) =>
    set((s) => ({ sessions: s.sessions.map((x) => (x.id === id ? { ...x, ...change } : x)) })),
  setActive: (repoId, id) =>
    set((s) => {
      const split = s.splitByRepo[repoId];
      const active = s.activeByRepo[repoId];
      const sessions = s.sessions.map((x) => (x.id === id && x.unread ? { ...x, unread: false } : x));
      if (split && split.other === id && active !== undefined) {
        // Already on screen in the other pane: that pane takes the focus.
        const otherSide = split.otherSide === "left" ? "right" : "left";
        return {
          sessions,
          activeByRepo: { ...s.activeByRepo, [repoId]: id },
          splitByRepo: { ...s.splitByRepo, [repoId]: { ...split, other: active, otherSide } },
        };
      }
      return { sessions, activeByRepo: { ...s.activeByRepo, [repoId]: id } };
    }),
  split: (repoId, id, left) =>
    set((s) => {
      const active = left ?? s.activeByRepo[repoId];
      const inRepo = (x: number | undefined) => s.sessions.some((y) => y.id === x && y.repoId === repoId);
      if (active === undefined || active === id || !inRepo(id) || !inRepo(active)) return s;
      const ratio = s.ratioByRepo[repoId] ?? 0.5;
      return {
        activeByRepo: { ...s.activeByRepo, [repoId]: id },
        splitByRepo: { ...s.splitByRepo, [repoId]: { other: active, otherSide: "left", ratio } },
      };
    }),
  unsplit: (repoId) => set((s) => (s.splitByRepo[repoId] ? { splitByRepo: without(s.splitByRepo, repoId) } : s)),
  focusPane: (repoId, side) =>
    set((s) => {
      const split = s.splitByRepo[repoId];
      const active = s.activeByRepo[repoId];
      if (!split || split.otherSide !== side || active === undefined) return s;
      const otherSide = side === "left" ? "right" : "left";
      return {
        activeByRepo: { ...s.activeByRepo, [repoId]: split.other },
        splitByRepo: { ...s.splitByRepo, [repoId]: { ...split, other: active, otherSide } },
      };
    }),
  setSplitRatio: (repoId, ratio) =>
    set((s) => {
      const split = s.splitByRepo[repoId];
      const r = clampRatio(ratio);
      return {
        ratioByRepo: { ...s.ratioByRepo, [repoId]: r },
        splitByRepo: split ? { ...s.splitByRepo, [repoId]: { ...split, ratio: r } } : s.splitByRepo,
      };
    }),
  move: (id, target, after) =>
    set((s) => {
      const item = s.sessions.find((x) => x.id === id);
      const other = s.sessions.find((x) => x.id === target);
      if (!item || !other || item.repoId !== other.repoId) return s;
      return { sessions: moveItem(s.sessions, item, other, after) };
    }),
  markAutoStarted: (repoId) => set((s) => ({ autoStarted: { ...s.autoStarted, [repoId]: true } })),
  clearAutoStarted: (repoId) =>
    set((s) => {
      const { [repoId]: _gone, ...rest } = s.autoStarted;
      return { autoStarted: rest };
    }),
  setVisible: (id, visible) =>
    set((s) => {
      const has = s.visibleIds.includes(id);
      if (has === visible) return s;
      return { visibleIds: visible ? [...s.visibleIds, id] : s.visibleIds.filter((v) => v !== id) };
    }),
}));

/** What each pane of a repo's terminal view shows: one pane, or left and right with the focused side. */
export function panesOf(activeId: number | undefined, split: Split | undefined) {
  if (activeId === undefined || !split) return { left: activeId, right: undefined, focused: "left" as const, ratio: 1 };
  const focused = split.otherSide === "left" ? ("right" as const) : ("left" as const);
  return {
    left: focused === "left" ? activeId : split.other,
    right: focused === "right" ? activeId : split.other,
    focused,
    ratio: split.ratio,
  };
}

export const sessionName = (s: Session) => s.title || `${kindInfo(s.kind).short} ${s.seq}`;
