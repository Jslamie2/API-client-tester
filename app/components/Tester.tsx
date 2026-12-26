"use client";
import { useIdleTimeout } from "./useIdleTimeout";
import type { SessionTiming } from "../../lib/sessionTiming";
import type { DocsLocation } from "./Documentation";
import PostmanLike from "./PostmanLike";
import { useEffect, useLayoutEffect, useState } from "react";
import { Home, Palette } from "lucide-react";

// Only used to identify the previous, unedited IndexedDB defaults.
const API = (
  process.env.NEXT_PUBLIC_API_URL || "https://agentic-backend.fly.dev/web/v1"
).replace(/\/$/, "");
const AUTH =
  process.env.NEXT_PUBLIC_AUTH_URL ||
  "https://community-backend.fly.dev/api/v1/user/me";
const themes = { light: "Light", dark: "Dark", pink: "Pink" };
type Theme = keyof typeof themes;
const themeKey = "dw-theme";

export default function Tester({
  timing,
  docs,
}: {
  timing: SessionTiming;
  docs?: DocsLocation;
}) {
  useIdleTimeout(timing);
  const [error, setError] = useState(false);
  async function home() {
    try {
      const response = await fetch("/api/session", { method: "DELETE" });
      if (!response.ok) throw Error();
      localStorage.setItem("dw-signed-out", String(Date.now()));
      location.replace("/");
    } catch {
      setError(true);
    }
  }
  useEffect(() => {
    function sync(e: StorageEvent) {
      if (e.key === "dw-signed-out") location.replace("/");
    }
    function restore(e: PageTransitionEvent) {
      if (e.persisted) location.reload();
    }
    window.addEventListener("storage", sync);
    window.addEventListener("pageshow", restore);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener("pageshow", restore);
    };
  }, []);
  const [theme, setTheme] = useState<Theme>("light");
  useLayoutEffect(() => {
    try {
      const saved = localStorage.getItem(themeKey);
      if (saved && Object.hasOwn(themes, saved)) setTheme(saved as Theme);
    } catch {}
  }, []);
  useLayoutEffect(() => {
    const { classList } = document.documentElement;
    classList.toggle("dark", theme === "dark");
    classList.toggle("pink", theme === "pink");
  }, [theme]);
  function chooseTheme(next: Theme) {
    setTheme(next);
    try {
      localStorage.setItem(themeKey, next);
    } catch {}
  }
  return (
    <main className="api-workspace min-h-screen bg-zinc-50 text-zinc-950 dark:bg-zinc-950 dark:text-zinc-50">
      <header className="sticky top-0 z-10 border-b border-zinc-200 bg-white/90 backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/90">
        <div className="mx-auto flex w-full items-center justify-between gap-2 p-2 sm:p-4">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <img
              alt=""
              src="/logo.jpeg"
              width={44}
              height={44}
              className="h-9 w-9 shrink-0 rounded-[27%] sm:h-11 sm:w-11"
            />
            <div>
              <h1 className="text-sm leading-tight sm:text-xl font-black">
                DashWisely API Tester
              </h1>
              <p className="hidden text-sm text-zinc-500 sm:block">
                {docs ? "API documentation" : "Team workspace"}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              onClick={home}
              className="flex items-center gap-2 rounded-xl bg-dw-burgundy px-2 sm:px-3 py-2 text-sm font-semibold text-white"
            >
              <Home size={16} />
              Home
            </button>
            <label className="flex items-center gap-1 rounded-xl bg-zinc-100 pl-2 text-sm font-semibold dark:bg-zinc-800">
              <Palette className="shrink-0" size={16} aria-hidden="true" />
              <select
                aria-label="Theme"
                value={theme}
                onChange={(e) => chooseTheme(e.target.value as Theme)}
                className="max-w-24 rounded-xl bg-zinc-100 py-2 pr-1 dark:bg-zinc-800 sm:max-w-none"
              >
                {Object.entries(themes).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
        {error && (
          <p role="alert">
            Sign out failed. Check the connection and try again.
          </p>
        )}
      </header>
      <div className="mx-auto w-full p-1.5 sm:p-4">
        <PostmanLike
          docs={docs}
          legacyEnvironment={`base_url=${API}\nauth_url=${AUTH}\njob_id=\ndevice_id=`}
        />
      </div>
    </main>
  );
}
