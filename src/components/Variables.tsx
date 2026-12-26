import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { ChevronDown, Check, Shuffle } from "lucide-react";
import {
  environmentValues,
  generateLocalValue,
  localGenerator,
  isTokenVariable,
  isVariableName,
} from "../../lib/client";

export type Rename = (next: string) => void;
export const VariableContext = createContext<
  (name: string, rename: Rename) => void
>(() => {});

export function VariableText({
  text,
  replace,
  shortcuts = false,
}: {
  text: string;
  replace: Rename;
  shortcuts?: boolean;
}) {
  const open = useContext(VariableContext);
  return (
    <>
      {text.split(/(\{\{[^{}\n]+\}\})/g).map((part, i, parts) => {
        const key = part.slice(2, -2).trim();
        if (i % 2 === 0 || !key) return shortcuts ? null : part;
        return (
          <button
            type="button"
            key={i}
            className="pointer-events-auto rounded bg-blue-100 text-blue-700 hover:underline focus-visible:outline-blue-500 dark:bg-blue-950 dark:text-blue-300"
            style={{ font: "inherit", lineHeight: "inherit" }}
            aria-label={(shortcuts ? "Set value for " : "Edit ") + key}
            aria-haspopup="dialog"
            title={"Edit " + key}
            onClick={() =>
              open(key, (next) =>
                replace(
                  parts
                    .map((v, j) => (i === j ? "{{" + next + "}}" : v))
                    .join(""),
                ),
              )
            }
          >
            {shortcuts ? key : part}
          </button>
        );
      })}
    </>
  );
}

// Keep the input native for keyboard editing, paste, selection and undo.
export function VariableField({
  value,
  change,
  label,
  placeholder,
  disabled = false,
  multiline = false,
  className = "",
}: {
  value: string;
  change: (value: string) => void;
  label: string;
  placeholder: string;
  disabled?: boolean;
  multiline?: boolean;
  className?: string;
}) {
  const overlay = useRef<HTMLDivElement>(null);
  const control = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  function sync() {
    if (control.current && overlay.current) {
      overlay.current.scrollLeft = control.current.scrollLeft;
      overlay.current.scrollTop = control.current.scrollTop;
    }
  }
  useLayoutEffect(sync, [value]);
  const style = multiline
    ? "text-base leading-5 md:text-xs"
    : "text-base leading-5 md:text-sm";
  const props = {
    "aria-label": label,
    disabled,
    placeholder,
    autoComplete: "off",
    spellCheck: false,
    ref: (node: HTMLInputElement | HTMLTextAreaElement | null) => {
      control.current = node;
    },
    className:
      "block w-full min-w-0 rounded-lg border border-zinc-200 bg-white px-2 py-2 font-mono text-transparent caret-zinc-900 placeholder:text-zinc-400 selection:bg-blue-200/60 dark:border-zinc-700 dark:bg-zinc-900 dark:caret-white " +
      style,
    value,
    onScroll: sync,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      change(e.target.value),
  };
  return (
    <div className={"relative min-w-0 flex-1 " + className}>
      {multiline ? (
        <textarea {...props} wrap="off" rows={10} />
      ) : (
        <input {...props} />
      )}
      <div
        ref={overlay}
        className={
          "pointer-events-none absolute inset-y-px inset-x-[9px] overflow-hidden whitespace-pre py-2 font-mono " +
          style
        }
      >
        <VariableText text={value} replace={change} />
      </div>
    </div>
  );
}

function VariablePicker({
  value,
  options,
  change,
}: {
  value: string;
  options: string[];
  change: Rename;
}) {
  const field = useRef<HTMLInputElement>(null);
  const active = useRef<HTMLLIElement>(null);
  // The arrow always opens the full list, even with an existing name in the input.
  const [query, setQuery] = useState<string | null>(null);
  const [index, setIndex] = useState(-1);
  const open = query !== null;
  const matches = query
    ? options.filter((key) => key.toLowerCase().includes(query))
    : options;
  useLayoutEffect(() => {
    active.current?.scrollIntoView({ block: "nearest" });
  }, [index, query]);
  function show(filter: string | null) {
    setIndex(-1);
    setQuery(filter);
  }
  function select(key: string) {
    change(key);
    show(null);
    field.current?.focus();
  }
  return (
    <div
      className="relative"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) show(null);
      }}
    >
      <label htmlFor="variable-name" className="font-semibold">
        Variable name
      </label>
      <div className="relative mt-2">
        <input
          id="variable-name"
          ref={field}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={open ? "variable-options" : undefined}
          aria-activedescendant={
            index >= 0 ? "variable-option-" + index : undefined
          }
          autoComplete="off"
          spellCheck={false}
          value={value}
          onChange={(e) => {
            change(e.target.value);
            show(e.target.value.trim().toLowerCase());
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              if (!open) setQuery("");
              if (matches.length)
                setIndex(
                  e.key === "ArrowDown"
                    ? (index + 1) % matches.length
                    : index <= 0
                      ? matches.length - 1
                      : index - 1,
                );
            } else if (e.key === "Enter" && open && matches[index]) {
              e.preventDefault();
              select(matches[index]);
            } else if (e.key === "Escape" && open) {
              e.preventDefault();
              show(null);
            }
          }}
          className="w-full rounded-lg border bg-transparent py-2 pl-3 pr-11 font-mono dark:border-zinc-700"
        />
        <button
          type="button"
          aria-label="Browse existing variables"
          title="Browse existing variables"
          aria-expanded={open}
          aria-haspopup="listbox"
          onClick={() => {
            show(open ? null : "");
            field.current?.focus();
            field.current?.select();
          }}
          className="absolute inset-y-px right-px grid w-10 place-items-center rounded-r-lg border-l border-zinc-200 text-blue-600 hover:bg-blue-50 dark:border-zinc-700 dark:text-blue-400 dark:hover:bg-zinc-800"
        >
          <ChevronDown size={18} className={open ? "rotate-180" : ""} />
        </button>
        {open && (
          <ul
            id="variable-options"
            role="listbox"
            aria-label="Existing variables"
            onMouseDown={(e) => e.preventDefault()}
            className="absolute top-full z-10 mt-1 max-h-40 w-full overflow-auto overscroll-contain rounded-lg border border-zinc-200 bg-white p-1 shadow-lg dark:border-zinc-700 dark:bg-zinc-900"
          >
            {matches.map((key, i) => (
              <li
                key={key}
                id={"variable-option-" + i}
                role="option"
                aria-selected={key === value}
                ref={index === i ? active : undefined}
                onClick={() => select(key)}
                className={
                  "flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-2 font-mono text-blue-700 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-zinc-800 " +
                  (index === i ? "bg-blue-100 dark:bg-blue-950" : "")
                }
              >
                <span className="break-all">{key}</span>
                {key === value && <Check size={15} className="shrink-0" />}
              </li>
            ))}
            {!matches.length && (
              <li
                role="presentation"
                className="px-2 py-2 text-xs text-zinc-500"
              >
                No matching variables. Type a new name to use it.
              </li>
            )}
          </ul>
        )}
      </div>
      <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
        {isVariableName(value.trim())
          ? "Changing the name updates only this occurrence."
          : "Enter a variable name without braces or special characters."}
      </p>
    </div>
  );
}

export function GenerateButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-300"
    >
      <Shuffle size={14} />
      Generate random token
    </button>
  );
}

export function VariableDialog({
  generated,
  name: original,
  options,
  rename,
  env,
  save,
  close,
  saveImage: upload,
}: {
  name: string;
  env: string;
  rename?: Rename;
  generated?: string;
  options: string[];
  save: (key: string, value: string) => void;
  close: (saved: boolean) => void;
  saveImage?: (file: File) => void;
}) {
  const panel = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(original);
  const [preview, setPreview] = useState(generated ? original : "");
  const name = draft.trim();
  const changed = name !== original;
  const valid = isVariableName(name);
  const saveImage = name === "image_base64" ? upload : undefined;
  const values = environmentValues(env);
  const secret = isTokenVariable(name);
  const [reveal, setReveal] = useState(false);
  // Older versions stored {{token}} in place of a missing value.
  const stored = values.get(name) ?? "";
  const saved = secret && stored === "{{token}}" ? "" : stored;
  useLayoutEffect(() => {
    const dialog = panel.current!;
    dialog.showModal();
    input.current?.focus();
    // Pasting replaces a saved token.
    if (secret) input.current?.select();
    return () => dialog.close();
  }, []);
  function commit() {
    if (!valid) return;
    const value = input.current?.value.trim();
    if (changed) rename?.(name);
    if (saveImage) {
      const file = input.current?.files?.[0];
      if (file) saveImage(file);
    } else if (value && value !== values.get(name)) {
      save(name, secret ? value.replace(/^Bearer\s+/i, "") : value);
    }
    close(changed || !!value);
  }
  return (
    <dialog
      ref={panel}
      aria-label={"Edit " + name}
      onCancel={() => close(false)}
      onClick={(e) => {
        if (e.target === panel.current) {
          if (preview === name) close(false);
          else commit();
        }
      }}
      className="m-auto w-[min(24rem,92vw)] rounded-2xl border border-zinc-200 bg-white p-0 text-sm text-zinc-900 shadow-xl backdrop:bg-black/35 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
    >
      <form
        className="space-y-4 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          commit();
        }}
      >
        {rename && (
          <VariablePicker options={options} value={draft} change={setDraft} />
        )}
        <label className="block font-semibold">
          {secret
            ? "Token variable"
            : saveImage
              ? "Upload image"
              : "Environment variable"}{" "}
          <span className="break-all font-mono text-blue-600 dark:text-blue-400">
            {"{{" + name + "}}"}
          </span>
          <input
            ref={input}
            key={name}
            required={!changed}
            aria-label={"Value for " + name}
            autoComplete="off"
            spellCheck={false}
            type={saveImage ? "file" : secret && !reveal ? "password" : "text"}
            accept={saveImage ? "image/*" : undefined}
            defaultValue={
              saveImage
                ? undefined
                : (generated ?? saved)
            }
            placeholder={
              secret
                ? "Paste token"
                : /url$/i.test(name)
                  ? "https://api.example.com"
                  : "Enter value"
            }
            className="mt-3 w-full rounded-lg border bg-transparent px-3 py-2 font-normal dark:border-zinc-700"
          />
        </label>
        {localGenerator(name) && (
          <div className="space-y-2">
            <GenerateButton
              onClick={() => {
                if (!input.current) return;
                input.current.value = generateLocalValue(name);
                setPreview(name);
                input.current.focus();
              }}
            />
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {/^device[-_]?id$/i.test(name)
                ? "Reuse the same device ID for subscriptions, uploads and unsubscribe. "
                : localGenerator(name) === "uuid"
                  ? "Generates a UUID v4. "
                  : "Generates 32 random bytes as hexadecimal. "}
              {preview === name && values.get(name)
                ? "Save replaces the existing value. "
                : ""}
              Save to reuse this value across requests.
            </p>
          </div>
        )}
        {secret && (
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            {name === "token" ? "Shared with the Auth tab. " : ""}Saved as
            plain text and visible to everyone who can sign in.{" "}
            <button
              type="button"
              className="font-semibold text-blue-600 dark:text-blue-400"
              onClick={() => setReveal(!reveal)}
            >
              {reveal ? "Hide value" : "Show value"}
            </button>
          </p>
        )}
        <div className="flex items-center justify-end gap-4">
          <button type="button" onClick={() => close(false)}>
            Cancel
          </button>
          <button
            disabled={!valid}
            type="submit"
            className="rounded-lg bg-dw-burgundy px-4 py-2 font-semibold text-white"
          >
            Save
          </button>
        </div>
      </form>
    </dialog>
  );
}
