import { useEffect } from "react";
import { idleTimeoutMs, type SessionTiming } from "../../lib/sessionTiming";

const activityEvents = [
  "keydown",
  "pointerdown",
  "pointermove",
  "touchmove",
  "wheel",
  "input",
  "click",
];
const reportInterval = 15000;

export function useIdleTimeout({
  expires,
  remainingMs,
  absoluteMs,
}: SessionTiming) {
  useEffect(() => {
    const key = "dw-last-activity";
    const headers = { "X-Session-Expiry": String(expires) };
    const start = Date.now();
    const absoluteEnd = start + absoluteMs;
    let last = start + remainingMs - idleTimeoutMs;
    let lastSent = 0;
    let timeout: number;
    let reportTimer: number | undefined;
    let leaving = false;

    function leave() {
      if (leaving) return;
      leaving = true;
      document.documentElement.classList.remove("dark", "pink");
      window.location.replace("/");
    }

    function check() {
      if (leaving) return false;
      // A suspended tab can wake up before its storage events arrive.
      try {
        const shared = JSON.parse(localStorage.getItem(key) ?? "null");
        if (shared?.expires === expires && Number.isFinite(shared.last))
          last = Math.max(last, shared.last);
      } catch {}
      const remaining =
        Math.min(last + idleTimeoutMs, absoluteEnd) - Date.now();
      clearTimeout(timeout);
      if (remaining <= 0) {
        void fetch("/api/session", {
          method: "DELETE",
          headers,
          keepalive: true,
        }).catch(() => {});
        leave();
        return false;
      }
      timeout = window.setTimeout(check, remaining);
      return true;
    }

    function report() {
      clearTimeout(reportTimer);
      reportTimer = undefined;
      if (!check()) return;
      lastSent = Date.now();
      void fetch("/api/session", {
        method: "PATCH",
        headers: {
          ...headers,
          "X-Activity-Age": String(Math.max(0, lastSent - last)),
        },
        keepalive: true,
      })
        .then((res) => {
          if (res.status === 401) leave();
        })
        .catch(() => {});
    }
    function activity(e: Event) {
      if (!e.isTrusted || document.hidden || leaving) return;
      const now = Date.now();
      if (now >= Math.min(last + idleTimeoutMs, absoluteEnd) && !check())
        return;
      if (now - last < 250 && e.type === "pointermove") return;
      last = now;
      try {
        localStorage.setItem(key, JSON.stringify({ expires, last }));
      } catch {}
      if (now - lastSent >= reportInterval) report();
      else if (reportTimer === undefined)
        reportTimer = window.setTimeout(
          report,
          reportInterval - (now - lastSent),
        );
    }
    function visibility() {
      if (document.hidden && reportTimer !== undefined) report();
      else check();
    }
    function sync(e: StorageEvent) {
      if (e.key === key) check();
    }
    check();
    for (const event of activityEvents)
      window.addEventListener(event, activity, {
        capture: true,
        passive: true,
      });
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("focus", check);
    window.addEventListener("storage", sync);
    return () => {
      clearTimeout(timeout);
      clearTimeout(reportTimer);
      for (const event of activityEvents)
        window.removeEventListener(event, activity, true);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("focus", check);
      window.removeEventListener("storage", sync);
    };
  }, [expires, remainingMs, absoluteMs]);
}
