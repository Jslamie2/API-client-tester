import { useEffect, useState, type FormEvent } from "react";
import { Copy, Check, ArrowRight, UserRound, LockKeyhole } from "lucide-react";
import type { SessionTiming } from "../lib/sessionTiming";
import { useIdleTimeout } from "./components/useIdleTimeout";
import { useSignOut } from "./components/useSignOut";

function Road() {
  return (
    <svg
      className="road-art"
      viewBox="0 0 700 860"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="sky" x2="0.75" y2="1">
          <stop stopColor="#ffe2ee" />
          <stop offset=".6" stopColor="#ffa8ce" />
          <stop offset="1" stopColor="#fa729f" />
        </linearGradient>
        <pattern id="grid" width="36" height="36" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1.2" fill="#730f3d" opacity=".17" />
        </pattern>
        <path
          id="road"
          d="M-70 850 C80 620 410 843 454 655 S67 563 134 393 S584 460 543 189"
        />
        <path
          id="star"
          d="M0 -24 Q2 -2 22 0 Q2 2 0 24 Q-2 2 -22 0 Q-2 -2 0 -24"
        />
      </defs>
      <rect width="700" height="860" fill="url(#sky)" />
      <rect width="700" height="860" fill="url(#grid)" />
      <g fill="none" stroke="#8c1e46" opacity=".19">
        {Array.from({ length: 15 }, (_, i) => (
          <g key={i}>
            <ellipse
              cx="32"
              cy="116"
              rx={95 + i * 15}
              ry={46 + i * 10}
              transform="rotate(-25 32 116)"
            />
            <ellipse
              cx="765"
              cy="706"
              rx={113 + i * 11}
              ry={156 + i * 15}
              transform="rotate(20 765 706)"
            />
          </g>
        ))}
      </g>
      <g fill="none" strokeLinecap="round">
        <use
          href="#road"
          stroke="#820d38"
          opacity=".28"
          strokeWidth="112"
          transform="translate(0 13)"
        />
        <use href="#road" stroke="#fff6f8" strokeWidth="110" />
        <use href="#road" stroke="#160f18" strokeWidth="98" />
        <use href="#road" stroke="#58414c" strokeWidth="76" />
        <use href="#road" stroke="#160f18" strokeWidth="73" />
        <use
          href="#road"
          stroke="white"
          strokeWidth="4"
          strokeDasharray="16 21"
          opacity=".65"
        />
        <use
          href="#road"
          className="road-streak"
          stroke="#ff559b"
          strokeWidth="10"
          strokeDasharray="170 1618"
        />
      </g>
      <g fill="white">
        <use href="#star" x="356" y="190" />
        <use href="#star" x="575" y="528" />
        <use href="#star" x="125" y="630" />
      </g>
      <circle
        cx="543"
        cy="189"
        r="18"
        stroke="white"
        strokeWidth="6"
        fill="#fc4389"
      />
      <circle
        className="road-pulse"
        cx="543"
        cy="189"
        r="32"
        stroke="#ffebf6"
        strokeWidth="4"
        fill="none"
      />
      <g className="road-pin">
        <path
          d="M543 166 Q493 116 493 86 A50 50 0 1 1 593 86 Q593 116 543 166"
          fill="#811438"
          stroke="white"
          strokeWidth="6"
        />
        <circle cx="543" cy="86" r="18" fill="white" />
      </g>
      <g className="road-traveler">
        <circle r="20" fill="#ff468f" stroke="white" strokeWidth="5" />
        <path d="M11 0 -7 -9 -4 0 -7 9Z" fill="white" />
      </g>
    </svg>
  );
}
// Shown instead of the sign-in form while the session is active. When it ends,
// the page reloads and shows the form again.
function SignedIn({ timing }: { timing: SessionTiming }) {
  useIdleTimeout(timing);
  const { signOut, failed } = useSignOut();
  return (
    <>
      <p className="mb-8 mt-5 text-zinc-300">You’re signed in.</p>
      <a
        href="/tester"
        className="flex w-full items-center justify-between rounded-xl bg-[#ffa0c7] px-5 py-4 font-bold text-black transition hover:bg-pink-200"
      >
        Dashboard
        <ArrowRight size={20} />
      </a>
      <button
        type="button"
        className="mt-5 text-sm text-zinc-300 underline"
        onClick={signOut}
      >
        Sign out
      </button>
      {failed && (
        <p role="alert" className="mt-4 text-sm text-pink-200">
          Sign out failed. Check the connection and try again.
        </p>
      )}
    </>
  );
}
export default function Welcome() {
  // undefined while checking, null when signed out.
  const [session, setSession] = useState<SessionTiming | null>();
  useEffect(() => {
    let active = true;
    fetch("/api/session", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => null)
      .then((timing) => {
        if (active) setSession(timing);
      });
    return () => {
      active = false;
    };
  }, []);
  const [setup, setSetup] = useState<{
    names: string[];
    setupId: string;
  } | null>(null);
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState<number | null>(null);
  async function copy(index: number) {
    if (!setup) return;
    try {
      await navigator.clipboard.writeText(
        index < 0 ? setup.names.join("\n") : setup.names[index],
      );
      setCopied(index);
      setError("");
    } catch {
      setError(
        "Clipboard unavailable. Select the usernames and copy them manually.",
      );
    }
  }
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  async function enter(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const payload = setup
      ? { setupId: setup.setupId, confirmed: saved }
      : { username: new FormData(e.currentTarget).get("username") };
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.status === 202) {
        setSetup(await res.json());
        setLoading(false);
        return;
      }
      if (res.status === 204) {
        location.replace("/tester");
        return;
      }
      setError(
        res.status === 409
          ? "Setup expired or was completed in another tab. Return to sign in to try again."
          : res.status === 403
            ? "Username not recognized. Check the spelling and capitalization."
            : res.status === 503
              ? "Sign-in is not set up. The server has no DW_ALLOWED_USERNAMES value."
              : "Unable to sign in. Please try again.",
      );
    } catch {
      setError("Unable to connect. Please try again.");
    }
    setLoading(false);
  }
  return (
    <main className="welcome">
      <div className="road-panel">
        <Road />
        <div className="absolute left-6 top-6 flex max-[850px]:rounded-2xl max-[850px]:bg-[#ffe2ee] max-[850px]:p-1.5 max-[850px]:pr-4 items-center gap-2 text-xl font-black tracking-tight text-black sm:left-10 sm:top-10">
          <img
            src="/logo.jpeg"
            alt=""
            width={48}
            height={48}
            className="h-10 w-10 rounded-[27%] sm:h-12 sm:w-12"
          />
          DashWisely
        </div>
      </div>
      <div className="flex items-center justify-center px-6 py-10 sm:px-12">
        <div className="w-full max-w-md">
          <div className="mb-7 flex items-center gap-2 text-xs font-bold uppercase tracking-[.2em] text-pink-300">
            <LockKeyhole size={15} />
            Team access
          </div>
          {setup ? (
            <form onSubmit={enter}>
              <h1 className="text-3xl font-black tracking-tight sm:text-4xl">
                Save your <span className="text-[#ff9ac4]">five usernames</span>
              </h1>
              <p className="mt-4 text-sm leading-6 text-zinc-300">
                These replace your original username. Any one of them will sign
                you in. Save all five in a password manager and keep them
                private.
              </p>
              <div className="my-5 space-y-2">
                {setup.names.map((name, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between gap-1 rounded-xl border border-white/15 bg-white/5 px-3 py-2"
                  >
                    <code className="select-all break-all text-xs text-pink-100 sm:text-sm">
                      {name}
                    </code>
                    <button
                      type="button"
                      aria-label={"Copy username " + (i + 1)}
                      className="shrink-0 rounded-lg p-2 hover:bg-white/10"
                      onClick={() => copy(i)}
                    >
                      {copied === i ? <Check size={16} /> : <Copy size={16} />}
                    </button>
                  </div>
                ))}
              </div>
              <button
                type="button"
                className="inline-flex items-center gap-2 text-sm font-bold text-pink-300"
                onClick={() => copy(-1)}
              >
                <Copy size={15} />
                {copied === -1 ? "All five copied" : "Copy all five"}
              </button>
              <p className="my-4 text-sm text-zinc-300">
                Confirm within 10 minutes. You won’t see this list again after
                setup.
              </p>
              <label className="mb-5 flex cursor-pointer items-center gap-3 text-sm font-semibold">
                <input
                  required
                  type="checkbox"
                  className="h-5 w-5 accent-pink-400"
                  checked={saved}
                  onChange={(e) => setSaved(e.target.checked)}
                />
                I’ve saved my five usernames
              </label>
              {error && (
                <p role="alert" className="mb-4 text-sm text-pink-200">
                  {error}
                </p>
              )}
              <button
                disabled={loading || !saved}
                className="flex w-full items-center justify-between rounded-xl bg-[#ffa0c7] px-5 py-4 font-bold text-black disabled:opacity-40"
              >
                Activate and open tester
                <ArrowRight size={20} />
              </button>
              <button
                type="button"
                disabled={loading}
                className="mt-5 text-sm text-zinc-300 underline"
                onClick={() => {
                  setSetup(null);
                  setSaved(false);
                  setCopied(null);
                  setError("");
                }}
              >
                Return to sign in
              </button>
            </form>
          ) : (
            <>
              <h1 className="text-[clamp(2.25rem,4.7vw,4.4rem)] font-black leading-[1.02] tracking-[-.055em]">
                DashWisely
                <br />
                <span className="text-[#ff9ac4]">Endpoint Tester</span>
              </h1>
              {session === undefined ? (
                <p role="status" className="mt-5 text-zinc-300">
                  Loading…
                </p>
              ) : session ? (
                <SignedIn timing={session} />
              ) : (
                <>
                  <p className="mb-8 mt-5 text-zinc-300">
                    Enter your username to open the API workspace.
                  </p>
                  <form onSubmit={enter}>
                    <label
                      className="block text-sm font-semibold"
                      htmlFor="username"
                    >
                      Username
                    </label>
                    <div className="relative mb-4 mt-2">
                      <UserRound
                        size={20}
                        className="absolute left-4 top-4 text-pink-200"
                      />
                      <input
                        required
                        id="username"
                        name="username"
                        type="password"
                        autoComplete="current-password"
                        autoCapitalize="none"
                        spellCheck={false}
                        placeholder="Your username"
                        className="h-[52px] w-full rounded-xl border border-white/20 bg-white/5 pl-12 pr-4 text-white placeholder:text-zinc-500 focus:border-pink-300"
                      />
                    </div>
                    {error && (
                      <p role="alert" className="mb-4 text-sm text-pink-200">
                        {error}
                      </p>
                    )}
                    <button
                      disabled={loading}
                      className="flex w-full items-center justify-between rounded-xl bg-[#ffa0c7] px-5 py-4 font-bold text-black transition hover:bg-pink-200 disabled:opacity-60"
                    >
                      {loading ? "Opening…" : "Open tester"}
                      <ArrowRight size={20} />
                    </button>
                  </form>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </main>
  );
}
