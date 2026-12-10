import { useEffect, useState } from "react";

/**
 * The current time in milliseconds, updated every `everyMs` while `active`.
 * For labels that age on their own ("4m", "quiet for a while") when nothing
 * else would re-render them.
 */
export function useNow(everyMs: number, active = true): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [everyMs, active]);
  return now;
}
