import { cn, duration, useNow } from "@/shared/lib";
import { shortCommand } from "../lib/command";
import { useChats, type RunningTask } from "../model/store";

/** Under a minute `duration` says "<1m", which tells nothing about a command that just started. */
function took(ms: number): string {
  const secs = Math.max(0, Math.floor(ms / 1000));
  return secs < 60 ? `${secs}s` : duration(ms);
}

function TaskRow({ task, now }: { task: RunningTask; now: number }) {
  return (
    <li
      title={`Running: ${task.command}`}
      style={{ paddingLeft: "12px" }}
      className="flex h-7 items-center gap-2 pr-2 text-[0.75rem]"
    >
      <span
        aria-hidden
        className={cn(
          "block size-[9px] shrink-0 rounded-full",
          "animate-spin border-[1.5px] border-repo/25 border-t-repo border-r-repo [animation-duration:1.1s] motion-reduce:animate-none",
        )}
      />
      <span className="min-w-0 flex-1 truncate font-mono text-[0.71875rem] text-foreground">{shortCommand(task.command)}</span>
      <span className="shrink-0 text-[0.6875rem] text-dim tabular-nums">{took(now - task.startedAt)}</span>
    </li>
  );
}

/**
 * The commands Claude Code has running in a session, such as `python s.py`
 * started in the background, under its row. Renders nothing when there are
 * none, or when they could not be read.
 */
export function BackgroundList({ session }: { session: number }) {
  const tasks = useChats((s) => s.tasks[session]);
  // The backend only sends a start time; tick so the time keeps growing between polls.
  const now = useNow(1000, !!tasks?.length);
  if (!tasks?.length) return null;

  return (
    <ul aria-label="Running commands" className="ml-[13px] border-l border-border pl-0.5">
      {tasks.map((t) => (
        <TaskRow key={`${t.pid}:${t.command}`} task={t} now={now} />
      ))}
    </ul>
  );
}
