import { useEffect, useState } from "react";
import { chatList, type ChatSummary } from "@/entities/chat";
import { errorMessage, logOnce } from "@/shared/api";

const POLL_MS = 10_000;

/** Past conversations started in `cwd`, reloaded while `open` and the window is visible. */
export function useChatHistory(cwd: string, open: boolean): ChatSummary[] | null {
  const [list, setList] = useState<{ cwd: string; items: ChatSummary[] } | null>(null);
  useEffect(() => {
    if (!open) return;
    let stopped = false;
    const load = () => {
      if (document.hidden) return;
      chatList(cwd)
        .then((items) => {
          if (!stopped) setList({ cwd, items });
        })
        .catch((e) => {
          logOnce("warn", `Could not list chats for ${cwd}: ${errorMessage(e)}`);
          if (!stopped) setList({ cwd, items: [] });
        });
    };
    load();
    const timer = setInterval(load, POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [cwd, open]);
  return list?.cwd === cwd ? list.items : null;
}
