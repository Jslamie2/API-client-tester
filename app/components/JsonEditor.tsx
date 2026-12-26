import { VariableText } from "./Variables";
import { useLayoutEffect, useMemo, useRef } from "react";

// Keep quoted strings intact, even when an escape or a quote is still being typed.
function highlight(source: string, onChange: (value: string) => void) {
  const pattern =
    /"(?:[^"\\\n]|\\.)*"?|\{\{[^{}\n]+\}\}|-?\d+(?:\.\d+)?(?:[Ee][+-]?\d+)?|\b(?:true|false|null)\b|[{}[\],:]/g;
  const parts: React.ReactNode[] = [];
  let cursor = 0;
  for (const match of source.matchAll(pattern)) {
    const text = match[0];
    const start = match.index;
    if (start > cursor) parts.push(source.slice(cursor, start));
    cursor = start + text.length;
    let color = "text-slate-500 dark:text-slate-400";
    if (text.startsWith('"')) {
      color = /^\s*:/.test(source.slice(cursor, cursor + 80))
        ? "text-blue-700 dark:text-sky-300"
        : "text-emerald-700 dark:text-emerald-300";
    } else if (text.startsWith("{{"))
      color = "text-pink-700 dark:text-pink-300";
    else if (/^[-\d]/.test(text)) color = "text-amber-700 dark:text-amber-300";
    else if (/^[tfn]/.test(text))
      color = "text-purple-700 dark:text-purple-300";
    parts.push(
      <span key={start} className={color}>
        {text.includes("{{") ? (
          <VariableText
            text={text}
            replace={(part) =>
              onChange(
                source.slice(0, start) +
                  part +
                  source.slice(start + text.length),
              )
            }
          />
        ) : (
          text
        )}
      </span>,
    );
  }
  parts.push(source.slice(cursor));
  return parts;
}

export function JsonEditor({
  value,
  onChange,
}: {
  value: string;
  onChange: (body: string) => void;
}) {
  const input = useRef<HTMLTextAreaElement>(null);
  const paint = useRef<HTMLPreElement>(null);
  const lines = useRef<HTMLDivElement>(null);
  const tokens = useMemo(() => highlight(value, onChange), [value, onChange]);
  const count = value.split("\n").length;
  function sync() {
    const area = input.current;
    if (!area || !paint.current || !lines.current) return;
    paint.current.style.transform = `translate(${-area.scrollLeft}px, ${-area.scrollTop}px)`;
    lines.current.style.transform = `translateY(${-area.scrollTop}px)`;
  }
  useLayoutEffect(sync, [value]);
  return (
    <div className="flex overflow-hidden rounded-xl border border-slate-200 bg-slate-50 font-mono text-base md:text-sm leading-6 focus-within:ring-2 focus-within:ring-blue-400 dark:border-zinc-700 dark:bg-[#10121b]">
      <div
        aria-hidden
        className="relative w-8 md:w-11 shrink-0 select-none overflow-hidden border-r border-slate-200 bg-slate-100 text-right text-xs leading-6 text-slate-500 dark:border-zinc-700 dark:bg-white/5 dark:text-zinc-400"
      >
        <div
          ref={lines}
          className="absolute inset-x-0 top-0 whitespace-pre py-3 pr-2 md:pr-3"
        >
          {Array.from({ length: count }, (_, i) => i + 1).join("\n")}
        </div>
      </div>
      <div className="relative min-w-0 flex-1 overflow-hidden">
        <pre
          ref={paint}
          className="pointer-events-none absolute left-0 top-0 z-[1] whitespace-pre p-3 font-mono text-base md:text-sm leading-6 text-slate-900 dark:text-slate-100"
        >
          {tokens}
        </pre>
        <textarea
          ref={input}
          className="relative block min-h-56 w-full resize-y whitespace-pre border-0 bg-transparent p-3 font-mono text-base md:text-sm leading-6 text-transparent caret-slate-900 placeholder:text-slate-400 selection:bg-blue-300/40 dark:caret-white"
          wrap="off"
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          aria-label="Body JSON"
          placeholder="{}"
          value={value}
          onScroll={sync}
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
    </div>
  );
}
