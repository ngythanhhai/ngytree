import { create } from "zustand";

export interface Session {
  /** Backend session id. */
  id: number;
  repoId: string;
  /** Number shown in the default name, counted per repo. */
  seq: number;
  /** Title the shell set through an escape sequence, if any. */
  title: string | null;
  status: "running" | "exited";
  exitCode: number | null;
  /** Output arrived while the session was not on screen. */
  unread: boolean;
}

interface SessionsState {
  sessions: Session[];
  activeByRepo: Record<string, number | undefined>;
  /** Repos that already got their first session automatically. */
  autoStarted: Record<string, true | undefined>;
  add: (session: Session) => void;
  remove: (id: number) => void;
  patch: (id: number, change: Partial<Session>) => void;
  setActive: (repoId: string, id: number) => void;
  markAutoStarted: (repoId: string) => void;
}

export const useSessions = create<SessionsState>((set) => ({
  sessions: [],
  activeByRepo: {},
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
      if (gone && activeByRepo[gone.repoId] === id) {
        const rest = sessions.filter((x) => x.repoId === gone.repoId);
        const index = s.sessions.filter((x) => x.repoId === gone.repoId).findIndex((x) => x.id === id);
        activeByRepo[gone.repoId] = rest[Math.min(index, rest.length - 1)]?.id;
      }
      return { sessions, activeByRepo };
    }),
  patch: (id, change) =>
    set((s) => ({ sessions: s.sessions.map((x) => (x.id === id ? { ...x, ...change } : x)) })),
  setActive: (repoId, id) =>
    set((s) => ({
      activeByRepo: { ...s.activeByRepo, [repoId]: id },
      sessions: s.sessions.map((x) => (x.id === id ? { ...x, unread: false } : x)),
    })),
  markAutoStarted: (repoId) => set((s) => ({ autoStarted: { ...s.autoStarted, [repoId]: true } })),
}));

export const sessionName = (s: Session) => s.title || `Session ${s.seq}`;
