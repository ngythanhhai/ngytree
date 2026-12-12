import { cn, hms, useNow } from "@/shared/lib";
import { CopyButton } from "@/shared/ui";
import { commandPath, shortCommand } from "../lib/command";
import { useChats, type FinishedTask, type RunningTask } from "../model/store";

/**
 * One command: running (a turning ring, how long so far) or ended (a hollow dot, how
 * long it ran). When it was started from a script with an absolute path, a button
 * copies the path, and a script that has since been deleted says so. A finished
 * row does not say it succeeded: the list sees a process end, not how it ended.
 */
function TaskRow({ task, now }: { task: RunningTask | FinishedTask; now: number }) {
  const ended = "endedAt" in task;
  const path = commandPath(task.command);
  const gone = useChats((s) => (path ? !!s.gone[path] : false));
  const took = hms((ended ? task.endedAt : now) - task.startedAt);

  return (
    <li
      title={`${ended ? `Finished after ${took}` : "Running"}: ${task.command}`}
      style={{ paddingLeft: "12px" }}
      className="group flex h-7 items-center gap-2 pr-1.5 text-[0.75rem]"
    >
      <span
        aria-hidden
        className={cn(
          "block size-[9px] shrink-0 rounded-full",
          ended
            ? "border border-dim"
            : "animate-spin border-[1.5px] border-repo/25 border-t-repo border-r-repo [animation-duration:1.1s] motion-reduce:animate-none",
        )}
      />
      <span
        className={cn(
          "min-w-0 flex-1 truncate font-mono text-[0.71875rem]",
          ended ? "text-muted-foreground" : "text-foreground",
          gone && "line-through decoration-dim",
        )}
      >
        {shortCommand(task.command)}
      </span>
      {gone && (
        <span title={`${path} no longer exists`} className="shrink-0 text-[0.6875rem] text-deleted">
          deleted
        </span>
      )}
      <span
        aria-label={ended ? `Finished after ${took}` : `Running for ${took}`}
        className="min-w-12 shrink-0 text-right text-[0.6875rem] text-dim tabular-nums"
      >
        {took}
      </span>
      {/* Every row keeps this slot, so the times line up whether or not there is a path to copy. */}
      {path ? (
        <CopyButton text={path} label="Copy path" className="size-5 shrink-0 opacity-0 group-hover:opacity-100 focus-visible:opacity-100" />
      ) : (
        <span aria-hidden className="size-5 shrink-0" />
      )}
    </li>
  );
}

/**
 * The commands Claude Code has running in a session, such as `python s.py` started
 * in the background, under its row, then the longer ones that ended. Renders nothing
 * when there are none, or when they could not be read.
 */
export function BackgroundList({ session }: { session: number }) {
  const tasks = useChats((s) => s.tasks[session]);
  const finished = useChats((s) => s.finished[session]);
  // The backend only sends a start time; tick so the time keeps growing between polls.
  const now = useNow(1000, !!tasks?.length);
  if (!tasks?.length && !finished?.length) return null;

  return (
    <ul aria-label="Commands" className="ml-[13px] border-l border-border pl-0.5">
      {tasks?.map((t) => (
        <TaskRow key={`${t.pid}:${t.command}`} task={t} now={now} />
      ))}
      {finished?.map((t) => (
        <TaskRow key={`done:${t.pid}:${t.startedAt}`} task={t} now={now} />
      ))}
    </ul>
  );
}
