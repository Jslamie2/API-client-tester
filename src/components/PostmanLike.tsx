import { BrowserPush, PushHistory, useBrowserPush } from "./BrowserPush";
import {
  bearerRequirement,
  bearerFor,
  subscribeUrl,
  pushNames,
  isSubscriptionRequest,
} from "../../lib/browserPush";
import {
  Article,
  DocsNavigation,
  DocsTab,
  docsLink,
  type DocsLocation,
} from "./Documentation";
import {
  exampleRequest,
  inCollection,
  type Guide,
} from "../../lib/documentation";
import { BodySyntaxError, jsonTemplate } from "../../lib/jsonBody";
import { CollectionTree } from "./CollectionTree";
import { useWorkspace } from "./useWorkspace";
import {
  type Rename,
  GenerateButton,
  VariableContext,
  VariableDialog,
  VariableField,
} from "./Variables";
import { SplitWorkspace } from "./CollectionDivider";
import { Rows, BodyEditor, readImage } from "./RequestEditors";
import { useRef, useState, useLayoutEffect } from "react";
import { Braces, Copy, Plus, Search, Send, Upload, Trash2 } from "lucide-react";
import { RelayError, sendRequest } from "../../lib/relay";
import { Btn, Card } from "./shared";
import {
  missingVariables,
  localGenerator,
  generateLocalValue,
  environmentValues,
  paramsFromUrl,
  withParams,
  type Draft,
  type Uploads,
  mask,
  methods,
  parseCurl,
  parseExport,
  prepare,
  newRequest,
  sanitize,
  savedToken,
  setEnvironmentValue,
  registerVariables,
  requestText,
  variableVault,
  variableNames,
} from "../../lib/client";

function protectedPreview(value: unknown, token: string): unknown {
  if (typeof value === "string") return mask(value, token);
  if (Array.isArray(value))
    return value.map((item) => protectedPreview(item, token));
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      /token$|password|^(authorization|(?:push_)?(?:auth|p256dh|endpoint)|images?|otp|secret|api[_-]?key)$/i.test(
        key,
      )
        ? "[redacted]"
        : protectedPreview(item, token),
    ]),
  );
}

// Documentation tests only need a sample from a long-running event stream.
async function streamPreview(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const timeout = setTimeout(() => void reader.cancel(), 10000);
  try {
    let preview = "";
    while (preview.length < 16384 && !/\r?\n\r?\n/.test(preview)) {
      const { value, done } = await reader.read();
      if (done) break;
      preview += decoder.decode(value, { stream: true });
    }
    return (
      preview.slice(0, 16384) || "No events received in the preview window."
    );
  } finally {
    clearTimeout(timeout);
    void reader.cancel();
  }
}

const colors: Record<string, string> = {
  GET: "text-green-600",
  POST: "text-amber-600",
  PUT: "text-blue-500",
  DELETE: "text-red-500",
  PATCH: "text-purple-500",
  HEAD: "text-teal-600",
  OPTIONS: "text-pink-500",
};
const field =
  "min-w-0 rounded-xl border border-zinc-200 bg-white px-3 py-2 dark:border-zinc-700 dark:bg-zinc-900";
const link =
  "inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400";

type RequestResult = {
  status?: number;
  ms: number;
  res?: unknown;
  err?: string;
};
// The old client used the URL as the name for standalone saves.
// Leave those rows in storage so existing collection indexes stay stable.
function isStandalone(row: Draft) {
  return row.folder === "My requests" && row.name === row.url;
}

export default function PostmanLike({
  legacyEnvironment,
  docs,
}: {
  legacyEnvironment: string;
  docs?: DocsLocation;
}) {
  const [pending, setPending] = useState<string[]>([]);
  const [generated, setGenerated] = useState<string>();
  const variable = pending[0];
  function generate(name: string) {
    setRename(undefined);
    setGenerated(generateLocalValue(name));
    setPending([name]);
  }
  const [rename, setRename] = useState<Rename>();
  function editVariable(key: string, replace: Rename) {
    setGenerated(undefined);
    setRename(() => replace);
    setPending(key ? [key] : []);
  }
  const {
    env,
    setEnv,
    imports,
    setImports,
    paths,
    setPaths,
    ready,
    status,
    externalChange,
  } = useWorkspace(legacyEnvironment);
  const [testing, setTesting] = useState(false);
  const [showToken, setShowToken] = useState(false);
  const token = savedToken(env);
  function setToken(value: string) {
    setEnv((prev) =>
      setEnvironmentValue(prev, "token", value.replace(/^Bearer\s+/i, "")),
    );
  }
  function saveVariables(request: Draft) {
    setEnv((prev) =>
      registerVariables(prev, requestText(request) + "\n" + prev),
    );
  }
  const [selectedIndex, select] = useState(-1);
  const current = imports[selectedIndex];
  const selected =
    current && (!docs || inCollection(current, docs.collection))
      ? current
      : undefined;
  function selectDoc(i: number) {
    if (!docs || !imports[i] || !inCollection(imports[i], docs.collection))
      return;
    setTesting(false);
    load(exampleRequest(imports[i]), i);
    window.history.replaceState(null, "", docsLink(docs.collection, i));
    window.scrollTo(0, 0);
  }
  function saveGuide(documentation: Guide) {
    if (!docs) change({ documentation });
    else
      setImports((rows) =>
        rows.map((row) =>
          row.id === selected?.id ? { ...row, documentation } : row,
        ),
      );
  }
  const folderSet = new Set<string>();
  for (const path of [
    ...paths,
    ...imports.filter((row) => !isStandalone(row)).map((row) => row.folder),
  ]) {
    const parts = path.split(" / ");
    for (let depth = 1; depth <= parts.length; depth++)
      folderSet.add(parts.slice(0, depth).join(" / "));
  }
  const folders = [...folderSet];
  const defaultFolder =
    folders.find((folder) => folder !== "My requests") ||
    folders[0] ||
    "Collection";
  const [d, setDraft] = useState(() => newRequest());
  const [creating, setCreating] = useState(false);
  const [collectionError, setCollectionError] = useState("");
  const [files, setFiles] = useState<Uploads>({});
  function switchMode(mode: Draft["mode"]) {
    const bodies = { ...d.bodies, [d.mode]: d.body };
    change({ mode, bodies, body: bodies[mode] ?? "" });
    notify("");
  }
  const [navigationOpen, setNavigationOpen] = useState(!docs);
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState("Headers");
  const [message, notify] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<RequestResult>();
  const [history, setHistory] = useState<string[]>([]);
  const push = useBrowserPush({
    draft: d,
    env,
    token,
    apply: (next, values) => {
      setEnv(values);
      change(next);
      setTab("Body");
      setResult(undefined);
      notify("");
    },
  });
  const requiredAuth = bearerRequirement(d, push.visible);
  const supplied = !!requiredAuth && !!bearerFor(d, env, token);
  const authVariable = requiredAuth?.variable;
  const file = useRef<HTMLInputElement>(null);
  // Remember the selected row separately from
  // the workspace so changing tabs does not create a SQLite revision.
  const restored = useRef(false);
  const opened = useRef<Draft | undefined>(undefined);
  useLayoutEffect(() => {
    if (!ready) return;
    if (docs) {
      if (!restored.current) {
        restored.current = true;
        const i =
          imports[docs.index] &&
          inCollection(imports[docs.index], docs.collection)
            ? docs.index
            : imports.findIndex((r) => inCollection(r, docs.collection));
        selectDoc(i);
      }
      return;
    }
    const storageKey = "dw-last-request";
    if (!restored.current) {
      restored.current = true;
      try {
        const last = JSON.parse(localStorage.getItem(storageKey) ?? "null");
        const at = last?.id
          ? imports.findIndex((row) => row.id === last.id)
          : (last?.index ?? -1);
        const row = imports[at];
        if (row && !isStandalone(row)) load(row, at);
        else if (last?.index === -1) {
          // Older versions stored only the URL, method and folder.
          const draft = last.draft ?? last;
          if (typeof draft.url === "string" && methods.includes(draft.method))
            setDraft({
              ...newRequest(),
              ...(last.draft ?? { url: draft.url, method: draft.method }),
              folder: folders.includes(draft.folder) ? draft.folder : "",
            });
        }
      } catch {}
      return;
    }
    const index = selectedIndex;
    const state =
      index >= 0 ? { index, id: imports[index]?.id } : { index, draft: d };
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
    } catch {}
  }, [ready, selectedIndex, d]);

  useLayoutEffect(() => {
    // Someone else changed the list. Follow the open request by its ID.
    const open = opened.current;
    if (!externalChange || !open) return;
    const index = imports.findIndex((row) => row.id === open.id);
    const row = imports[index];
    if (docs) {
      if (!row || !inCollection(row, docs.collection))
        selectDoc(imports.findIndex((r) => inCollection(r, docs.collection)));
      else if (JSON.stringify(row) !== JSON.stringify(open)) selectDoc(index);
      else select(index);
    } else if (!row) {
      load(newRequest(), -1);
      notify("Someone else deleted the request you had open.");
    } else {
      select(index);
      if (JSON.stringify(row) !== JSON.stringify(open)) setDraft(row);
    }
  }, [externalChange]);
  // Runs after the effect above, so that one still sees the previous request.
  useLayoutEffect(() => {
    opened.current = imports[selectedIndex];
  }, [imports, selectedIndex]);
  function addEndpoint(folder: string) {
    load(newRequest("", "", folder), -1);
    setTab("Params");
  }
  function createCollection(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(
      new FormData(event.currentTarget).get("collection") || "",
    ).trim();
    if (!name || name.includes(" / "))
      return setCollectionError(
        "Enter a collection name without a folder separator.",
      );
    if (folders.some((folder) => folder.toLowerCase() === name.toLowerCase()))
      return setCollectionError("That collection already exists.");
    setPaths((prev) => [...prev, name]);
    setCreating(false);
    setSearch("");
    addEndpoint(name);
  }
  function remove(target: string | number) {
    const inPath = (path: string) =>
      typeof target === "string" &&
      (path === target || path.startsWith(target + " / "));
    const remaining = imports.filter((row, i) =>
      typeof target === "number" ? i !== target : !inPath(row.folder),
    );
    const count = imports.length - remaining.length;
    const prompt =
      typeof target === "number"
        ? "Delete endpoint “" + imports[target].name + "” from this collection?"
        : "Delete “" +
          target +
          "” and all subfolders? This removes " +
          count +
          " endpoint" +
          (count === 1 ? "" : "s") +
          " including any hidden by search.";
    if (!window.confirm(prompt)) return;
    setPaths(folders.filter((path) => !inPath(path)));
    setImports(remaining);
    if (selected) {
      const index = remaining.indexOf(selected);
      if (index < 0) load(newRequest(), -1);
      else {
        select(index);
        if (inPath(d.folder)) setDraft({ ...d, folder: selected.folder });
      }
    } else if (inPath(d.folder)) setDraft({ ...d, folder: "" });
    notify("Removed from workspace.");
  }
  function saveRequest() {
    const saved = {
      ...d,
      id: selected?.id,
      name: d.name.trim() || selected?.name || d.url,
      folder: d.folder || defaultFolder,
    };
    saveVariables(saved);
    if (selectedIndex >= 0) {
      if (selected && selected.folder !== saved.folder) setPaths(folders);
      setImports((rows) =>
        rows.map((row) => (row.id === saved.id ? saved : row)),
      );
    } else {
      // Only an explicit Add to collection can append a new row.
      select(imports.length);
      setImports((rows) => [...rows, saved]);
    }
    setDraft(saved);
    setSearch("");
    notify("");
  }
  function load(request: Draft, index: number) {
    setNavigationOpen(false);
    if (window.matchMedia("(max-width: 767px)").matches) window.scrollTo(0, 0);
    setRename(undefined);
    setGenerated(undefined);
    setPending([]);
    select(index);
    if (!docs) saveVariables(request);

    setFiles({});
    setDraft(request);
    setResult(undefined);
    notify("");
    setTab(
      isSubscriptionRequest(request) || request.body || request.mode !== "raw"
        ? "Body"
        : request.params?.length
          ? "Params"
          : "Headers",
    );
  }
  function change(patch: Partial<Draft>) {
    const next = { ...d, ...patch };
    if (patch.url !== undefined && !patch.params) {
      const disabled = d.params?.filter((row) => row.disabled) ?? [];
      const active = paramsFromUrl(next.url);
      next.params = disabled.length ? [...active, ...disabled] : undefined;
    }
    setDraft(next);
    autosave(next);
  }
  // Every edit to a saved request goes straight to the workspace.
  function autosave(next: Draft) {
    if (docs || !selected) return;
    const saved = {
      ...next,
      id: selected.id,
      // Keep the last name while the field is empty.
      name: next.name.trim() ? next.name : selected.name,
      folder: next.folder || selected.folder,
    };
    // Keep the old folder listed when its last request moves out.
    if (saved.folder !== selected.folder) setPaths(folders);
    setImports((rows) =>
      rows.map((row) => (row.id === saved.id ? saved : row)),
    );
  }
  async function importFiles(files: File[]) {
    const addedPaths: string[] = [];
    let added: Draft[] = [],
      environment: string | undefined;
    try {
      const sources = await Promise.all(
        files.map(async (f) => JSON.parse(await f.text())),
      );
      // Read environments first so collection tokens are added to them.
      for (const data of sources)
        if (Array.isArray(data.values)) environment = parseExport(data).env;
      if (environment !== undefined && token && !savedToken(environment))
        environment = setEnvironmentValue(environment, "token", token);
      const vault = variableVault(environment ?? env);
      for (const data of sources) {
        const parsed = parseExport(data, vault);
        if (!parsed.requests) continue;
        added.push(...parsed.requests);
        addedPaths.push(...parsed.paths);
      }
      setEnv(
        registerVariables(
          vault.env,
          [...added.map(requestText), vault.env].join("\n"),
        ),
      );
      if (addedPaths.length) {
        setPaths((prev) => Array.from(new Set([...prev, ...addedPaths])));
        setSearch("");
        if (!added.length) addEndpoint(addedPaths[0]);
      }
      if (added.length) {
        setImports((prev) => [...prev, ...added]);
        setSearch("");
        load(added[0], imports.length);
      }
      if (environment !== undefined) setTab("Environment");
      notify(
        [
          added.length
            ? added.length + " requests"
            : addedPaths.length
              ? "Empty collection"
              : "",
          environment !== undefined ? "environment" : "",
        ]
          .filter(Boolean)
          .join(" and ") + " imported.",
      );
    } catch {
      notify("Choose a Postman v2 collection or environment JSON file.");
    }
  }
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      notify("Copied to clipboard.");
    } catch {
      notify("Clipboard unavailable. Check browser permissions.");
    }
  }
  function reportRequestError(error: unknown, fallback: string) {
    if (error instanceof BodySyntaxError) {
      setTab("Body");
      setResult(undefined);
      notify(error.message);
    } else notify(fallback);
  }
  function copyCurl() {
    try {
      let safe = env;
      for (const key of pushNames) safe = setEnvironmentValue(safe, key, "");
      void copy(
        push.template(
          prepare(sanitize(d, token), safe, token, true, files).curl,
        ),
      );
    } catch (error) {
      reportRequestError(error, "Check headers and body fields.");
    }
  }
  async function send() {
    notify("");
    let missing: string[];
    try {
      missing = missingVariables(d, push.sendEnv, token, files);
      if (
        push.visible &&
        missing.some((name) => pushNames.some((key) => key === name))
      ) {
        setTab("Body");
        notify(
          "Choose Generate Browser Subscription to fill the browser credentials.",
        );
        return;
      }
    } catch (error) {
      reportRequestError(
        error,
        "Check form fields and variable values before sending.",
      );
      return;
    }
    if (missing.length) {
      setRename(undefined);
      setGenerated(undefined);
      setPending(missing);
      return;
    }
    let request;
    try {
      const sendsBody = !["GET", "HEAD"].includes(d.method);
      if (sendsBody && d.mode === "binary" && !files.binary) {
        notify("Choose a binary file before sending.");
        return;
      }
      if (
        sendsBody &&
        d.mode === "formdata" &&
        JSON.parse(d.body || "[]").some(
          (
            row: { type?: string; disabled?: boolean; key: string },
            i: number,
          ) =>
            !row.disabled &&
            row.type === "file" &&
            (!files[i] || !row.key.trim()),
        )
      ) {
        notify(
          "Choose a file and enter its field name, or uncheck unused file rows.",
        );
        return;
      }
      let encoded: string | undefined;
      if (
        sendsBody &&
        d.mode === "raw" &&
        d.body.trim() &&
        /\{\{\s*image_base64\s*\}\}/.test(jsonTemplate(d.body).clean)
      ) {
        if (!files.image) {
          notify("Choose an image or remove the image placeholder.");
          return;
        }
        setBusy(true);
        try {
          encoded = await readImage(files.image);
        } finally {
          setBusy(false);
        }
      }
      request = prepare(d, push.sendEnv, token, false, files, encoded);
      if (push.data && request.url !== subscribeUrl) {
        notify(
          "Browser credentials can only be sent to the DashWisely Web API subscription URL.",
        );
        return;
      }
      const { url } = request;
      const target = new URL(url);
      if (
        !["http:", "https:"].includes(target.protocol) ||
        !methods.includes(d.method) ||
        /\{\{.+?\}\}/.test(url)
      )
        throw Error();
      if (
        token &&
        !window.confirm(
          "This request may include your session token. Send to " +
            mask(target.origin, token) +
            "?",
        )
      )
        return;
    } catch (error) {
      reportRequestError(
        error,
        "Check the URL, method, variables, headers and body fields.",
      );
      return;
    }
    const { url, init } = request;
    const outcome: RequestResult = { ms: 0 };
    setBusy(true);
    setResult(undefined);
    const start = performance.now();
    try {
      const res = await sendRequest(url, init, location.origin);
      outcome.status = res.status;
      push.sent(res.status, url, init);
      const text =
        docs &&
        res.headers.get("content-type")?.includes("text/event-stream") &&
        res.body
          ? await streamPreview(res.body)
          : await res.text();
      let data: unknown = text || "(empty response)";
      try {
        data = JSON.parse(text);
      } catch {}
      outcome.res = docs || push.visible ? protectedPreview(data, token) : data;
    } catch (error) {
      outcome.err =
        error instanceof RelayError
          ? error.message
          : "Request failed. Check the URL and network. Local addresses also need CORS.";
    }
    outcome.ms = Math.round(performance.now() - start);
    setBusy(false);
    setResult(outcome);
    setHistory((prev) =>
      [
        d.method +
          " · " +
          mask(d.name || url.split("?")[0], token) +
          " · " +
          (outcome.status || "Failed") +
          " · " +
          outcome.ms +
          " ms",
        ...prev,
      ].slice(0, 20),
    );
  }
  const response =
    result?.err ??
    (typeof result?.res === "string"
      ? result.res
      : JSON.stringify(result?.res, null, 2));
  const generators =
    push.visible && tab === "Body"
      ? []
      : tab === "Environment"
        ? Array.from(environmentValues(env).keys()).filter(localGenerator)
        : variableNames("", [d]).filter(localGenerator);
  const groups = new Map<string, number[]>();
  if (!search.trim()) for (const path of folders) groups.set(path, []);
  for (const [index, r] of imports.entries()) {
    if (isStandalone(r)) continue;
    if (
      ![r.name, r.folder, r.method, r.url]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase())
    )
      continue;
    const folder = r.folder;
    if (!groups.has(folder)) groups.set(folder, []);
    groups.get(folder)!.push(index);
  }
  return (
    <VariableContext.Provider value={editVariable}>
      {variable && (
        <VariableDialog
          key={variable}
          name={variable}
          generated={generated}
          env={push.sendEnv}
          rename={rename}
          options={rename ? variableNames(env, [d, ...imports]) : []}
          save={(key, value) => {
            setEnv((prev) => setEnvironmentValue(prev, key, value));
            notify("");
          }}
          saveImage={
            d.mode === "raw"
              ? (image) => setFiles({ ...files, image })
              : undefined
          }
          close={(saved) => setPending((prev) => (saved ? prev.slice(1) : []))}
        />
      )}
      <Card
        right={
          <span
            role="status"
            className="text-xs text-zinc-500 dark:text-zinc-400"
          >
            {!selected && d.url && ready && status === "Saved to SQLite"
              ? "Workspace saved · New request is a draft"
              : status}
          </span>
        }
        title={
          docs ? "API documentation" : "DashWisely API Client"
        }
        icon={
          <Braces className="shrink-0 text-dw-burgundy dark:text-rose-400" />
        }
      >
        <div inert={!!push.operation}>
          <SplitWorkspace
            label={docs ? "Browse endpoints" : "Collections"}
            open={navigationOpen}
            toggle={() => setNavigationOpen((v) => !v)}
            sidebar={
              docs ? (
                <DocsNavigation
                  requests={imports}
                  collection={docs.collection}
                  index={selectedIndex}
                  select={selectDoc}
                  busy={busy}
                  colors={colors}
                />
              ) : (
                <aside className="min-w-0 border-b bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-950 md:border-b-0">
                  <div className="hidden bg-black px-4 py-3 font-bold text-white md:block">
                    DashWisely API Client
                  </div>
                  <div className="space-y-3 p-3">
                    <div className="flex flex-wrap gap-2">
                      <Btn
                        variant="ghost"
                        disabled={!ready || busy}
                        onClick={() =>
                          addEndpoint(selected?.folder || defaultFolder)
                        }
                      >
                        <Plus size={15} />
                        New endpoint
                      </Btn>
                      <Btn
                        disabled={!ready || busy}
                        onClick={() => file.current?.click()}
                      >
                        <Upload size={15} />
                        Import
                      </Btn>
                    </div>
                    {creating ? (
                      <form className="space-y-2" onSubmit={createCollection}>
                        <input
                          required
                          autoFocus
                          className={field + " w-full"}
                          aria-label="Collection name"
                          placeholder="Collection name"
                          name="collection"
                          onChange={() => setCollectionError("")}
                        />
                        {collectionError && (
                          <p role="alert" className="text-xs text-rose-500">
                            {collectionError}
                          </p>
                        )}
                        <div className="flex gap-3">
                          <button className="rounded-lg bg-dw-burgundy px-3 py-2 font-semibold text-white">
                            Create
                          </button>
                          <button
                            type="button"
                            onClick={() => setCreating(false)}
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    ) : (
                      <button
                        className={link}
                        disabled={busy || !ready}
                        onClick={() => {
                          setCollectionError("");
                          setCreating(true);
                        }}
                      >
                        <Plus size={15} />
                        New collection
                      </button>
                    )}
                    <input
                      ref={file}
                      hidden
                      multiple
                      type="file"
                      accept=".json,application/json"
                      onChange={(e) => {
                        if (e.target.files?.length)
                          void importFiles([...e.target.files]);
                        e.target.value = "";
                      }}
                    />
                    <label className="relative block">
                      <Search
                        className="absolute left-3 top-3 text-zinc-400"
                        size={15}
                      />
                      <input
                        type="search"
                        aria-label="Search requests"
                        className={field + " w-full pl-9"}
                        value={search}
                        placeholder="Search requests"
                        onChange={(e) => setSearch(e.target.value)}
                      />
                    </label>
                    <div className="max-h-[45dvh] overflow-auto md:max-h-[calc(100dvh-375px)] md:min-h-72">
                      {ready && !groups.size && (
                        <p className="px-1 text-xs leading-5 text-zinc-500 dark:text-zinc-400">
                          {folders.length
                            ? "No matching requests"
                            : "Create a collection or import one from Postman."}
                        </p>
                      )}
                      <CollectionTree
                        groups={groups}
                        add={addEndpoint}
                        remove={remove}
                        busy={busy}
                        search={search.trim()}
                        renderRequest={(i) => {
                          const r = imports[i];
                          return (
                            <div className="flex items-center" key={i}>
                              <button
                                disabled={busy}
                                onClick={() => load(r, i)}
                                aria-pressed={selectedIndex === i}
                                className="flex min-w-0 flex-1 items-center gap-1 rounded-lg px-1 py-2 text-left hover:bg-zinc-200 aria-pressed:bg-blue-100 dark:hover:bg-zinc-800 dark:aria-pressed:bg-blue-950"
                              >
                                <b
                                  className={
                                    "w-14 shrink-0 text-xs " + colors[r.method]
                                  }
                                >
                                  {r.method}
                                </b>
                                <span className="min-w-0 break-words md:truncate">
                                  {r.name}
                                </span>
                              </button>
                              <button
                                disabled={busy}
                                title="Delete endpoint"
                                aria-label={"Delete endpoint " + r.name}
                                onClick={() => remove(i)}
                                className="rounded p-1.5 text-zinc-500 hover:bg-rose-100 hover:text-rose-700"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          );
                        }}
                      />
                    </div>
                  </div>
                </aside>
              )
            }
          >
            {/* Wait for blur so half-typed variable names are not saved. */}
            <div
              className="min-w-0 space-y-3 p-2.5 sm:space-y-4 sm:p-5"
              onBlur={() => {
                if (ready && !docs) saveVariables(d);
              }}
            >
              {docs &&
                (selected ? (
                  <Article
                    key={selectedIndex}
                    request={selected}
                    sample={exampleRequest(selected)}
                    save={saveGuide}
                    token={token}
                    color={colors[selected.method]}
                    testing={testing}
                    tryIt={() => {
                      setTesting(!testing);
                      if (!testing)
                        requestAnimationFrame(() =>
                          document
                            .getElementById("test-endpoint")
                            ?.scrollIntoView(),
                        );
                    }}
                  />
                ) : (
                  <p>
                    {ready
                      ? "This collection has no available endpoints."
                      : "Loading documentation…"}
                  </p>
                ))}
              {(!docs || (selected && testing)) && (
                <>
                  {!docs && (
                    <div className="request-actions flex flex-wrap items-center gap-x-3 gap-y-1 sm:gap-3">
                      <input
                        aria-label="Request name"
                        placeholder="Untitled request"
                        className="min-w-0 w-full flex-auto rounded bg-transparent p-1 font-bold sm:w-36"
                        value={d.name}
                        onChange={(e) => change({ name: e.target.value })}
                      />
                      {folders.length > 0 && (
                        <select
                          aria-label="Collection folder"
                          className={
                            field +
                            " w-full max-w-full text-xs sm:w-auto sm:max-w-56"
                          }
                          value={d.folder || defaultFolder}
                          onChange={(e) => change({ folder: e.target.value })}
                        >
                          {folders.map((folder) => (
                            <option key={folder} value={folder}>
                              {folder}
                            </option>
                          ))}
                        </select>
                      )}
                      <button
                        className={link + " disabled:opacity-40"}
                        disabled={!ready || !d.url.trim()}
                        onClick={saveRequest}
                      >
                        {selected ? "Save request" : "Add to collection"}
                      </button>
                      <button
                        className={link}
                        onClick={() => setTab("Import cURL")}
                      >
                        Import cURL
                      </button>
                      <button
                        className={link + " disabled:opacity-40"}
                        disabled={!d.url.trim()}
                        onClick={copyCurl}
                      >
                        <Copy size={14} />
                        Copy cURL
                      </button>
                    </div>
                  )}
                  {docs && (
                    <button
                      className={link}
                      disabled={busy}
                      onClick={() => {
                        if (selected)
                          load(exampleRequest(selected), selectedIndex);
                      }}
                    >
                      Reset test inputs
                    </button>
                  )}
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
                    <select
                      disabled={!ready}
                      aria-label="Method"
                      value={d.method}
                      onChange={(e) => change({ method: e.target.value })}
                      className={field + " font-bold " + colors[d.method]}
                    >
                      {methods.map((m) => (
                        <option key={m}>{m}</option>
                      ))}
                    </select>
                    <VariableField
                      className="col-span-2 row-start-2 sm:col-span-1 sm:row-auto"
                      label="Request URL"
                      placeholder="Enter a request URL"
                      value={d.url}
                      change={(url) => change({ url })}
                      disabled={!ready}
                    />
                    <Btn
                      variant="green"
                      disabled={busy || !ready || !d.url.trim()}
                      onClick={send}
                    >
                      <Send size={16} />
                      {busy ? "Sending…" : "Send"}
                    </Btn>
                  </div>
                  <div
                    role="status"
                    className="text-xs text-blue-600 empty:hidden dark:text-blue-400"
                  >
                    {message}
                  </div>
                  {requiredAuth && (
                    <div
                      className={
                        "flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-xs " +
                        (supplied
                          ? "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
                          : "border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100")
                      }
                    >
                      <div className="min-w-0 flex-1 basis-56 space-y-1">
                        <strong className="block">
                          {supplied
                            ? "Bearer token supplied"
                            : "Bearer token required"}
                          {authVariable && (
                            <code className="ml-2 inline-block max-w-full break-all">
                              {"{{" + authVariable + "}}"}
                            </code>
                          )}
                        </strong>
                        {!supplied && (
                          <p>
                            {push.visible
                              ? "Set your Web API token before generating or resetting a browser subscription. "
                              : "Set your token before sending this request. "}
                            {authVariable
                              ? "Sign in to the API and paste the access token from its login response."
                              : "Check the Authorization value in Headers."}
                          </p>
                        )}
                        {supplied && (
                          <p>
                            The server checks this token when you make a
                            request.
                          </p>
                        )}
                      </div>
                      {authVariable ? (
                        <button
                          type="button"
                          className={link}
                          onClick={() => {
                            setGenerated(undefined);
                            setRename(undefined);
                            setPending([authVariable]);
                          }}
                        >
                          {supplied ? "Update token" : "Set access token"}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className={link}
                          onClick={() => setTab("Headers")}
                        >
                          View Headers
                        </button>
                      )}
                    </div>
                  )}
                  <div className="editor-tabs flex flex-wrap gap-x-4 border-b dark:border-zinc-700">
                    {[
                      "Params",
                      "Headers",
                      "Auth",
                      "Body",
                      ...(docs ? [] : ["Environment", "Documentation"]),
                    ].map((t) => (
                      <button
                        key={t}
                        aria-pressed={tab === t}
                        onClick={() => setTab(t)}
                        className="border-b-2 border-transparent py-2 font-semibold text-zinc-500 aria-pressed:border-dw-burgundy aria-pressed:text-dw-burgundy dark:text-zinc-400 dark:aria-pressed:border-rose-400 dark:aria-pressed:text-rose-400"
                      >
                        {t}
                        {t === "Auth" && token ? " •" : ""}
                      </button>
                    ))}
                  </div>
                  <div className="min-h-44 space-y-3 md:min-h-[24vh]">
                    {tab !== "Documentation" &&
                      tab !== "Auth" &&
                      tab !== "Import cURL" &&
                      generators.map((name) => (
                        <div
                          key={name}
                          className="flex flex-wrap items-center gap-2 text-xs"
                        >
                          <code className="font-semibold text-blue-700 dark:text-blue-300">
                            {"{{" + name + "}}"}
                          </code>
                          <GenerateButton onClick={() => generate(name)} />
                        </div>
                      ))}
                    {tab === "Documentation" ? (
                      <DocsTab
                        key={selectedIndex}
                        folders={folders}
                        requests={imports}
                        d={d}
                        index={selectedIndex}
                        save={saveGuide}
                        status={status}
                        token={token}
                      />
                    ) : tab === "Params" ? (
                      <Rows
                        label="parameter"
                        rows={d.params ?? paramsFromUrl(d.url)}
                        update={(params) =>
                          change({ params, url: withParams(d.url, params) })
                        }
                      />
                    ) : tab === "Headers" ? (
                      <Rows
                        label="header"
                        rows={d.headers}
                        update={(headers) => change({ headers })}
                      />
                    ) : tab === "Auth" ? (
                      <>
                        <label className="block">
                          Bearer token
                          <input
                            type={showToken ? "text" : "password"}
                            autoComplete="off"
                            spellCheck={false}
                            className={field + " mt-2 w-full"}
                            placeholder="Paste Bearer token"
                            value={token}
                            onChange={(e) => setToken(e.target.value)}
                          />
                        </label>
                        <div className="flex flex-wrap items-center gap-3 text-xs">
                          <p>
                            {authVariable === "access_token"
                              ? "This is the fallback token. A saved access_token takes precedence for this request."
                              : "Applies to requests without an Authorization header."}{" "}
                            Saved as plain text and visible to everyone who can sign in.
                          </p>
                          {token && (
                            <button
                              className={link}
                              onClick={() => setShowToken(!showToken)}
                            >
                              {showToken ? "Hide token" : "Show token"}
                            </button>
                          )}
                          {token && (
                            <button
                              className={link}
                              onClick={() => setToken("")}
                            >
                              Remove token
                            </button>
                          )}
                        </div>
                      </>
                    ) : tab === "Environment" ? (
                      <div>
                        Environment variables · key=value
                        {push.data && (
                          <p className="my-2 text-xs text-blue-600 dark:text-blue-300">
                            push_endpoint, push_p256dh and push_auth are filled
                            privately from this browser at send time. Inspect
                            their values in Body.
                          </p>
                        )}
                        <VariableField
                          multiline
                          className="mt-2"
                          disabled={!ready}
                          label="Environment variables"
                          placeholder="key=value"
                          value={env}
                          change={setEnv}
                        />
                      </div>
                    ) : tab === "Body" ? (
                      <>
                        {push.visible && (
                          <BrowserPush push={push} busy={busy} />
                        )}
                        <BodyEditor
                          draft={
                            push.data && d.mode === "raw"
                              ? { ...d, body: push.display(d.body) }
                              : d
                          }
                          change={(patch) =>
                            change(
                              patch.body !== undefined &&
                                push.data &&
                                d.mode === "raw"
                                ? { ...patch, body: push.template(patch.body) }
                                : patch,
                            )
                          }
                          files={files}
                          setFiles={setFiles}
                          switchMode={switchMode}
                          notify={notify}
                        />
                      </>
                    ) : (
                      <label className="block">
                        Paste a cURL command to load it without sending
                        <input
                          type="password"
                          autoComplete="off"
                          className={field + " mt-2 w-full"}
                          placeholder="Paste cURL"
                          onPaste={(e) => {
                            e.preventDefault();
                            try {
                              const vault = variableVault(env);
                              const parsed = parseCurl(
                                e.clipboardData.getData("text"),
                                vault,
                              );
                              setEnv(vault.env);
                              const next = {
                                ...parsed,
                                documentation: d.documentation,
                                name: d.name || parsed.name,
                                folder: d.folder || defaultFolder,
                              };
                              load(next, selectedIndex);
                              autosave(next);
                            } catch {
                              notify("Invalid or unsupported cURL command.");
                            }
                          }}
                        />
                      </label>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 border-t pt-3 dark:border-zinc-700">
                    <b>Response</b>
                    {result && (
                      <>
                        <span
                          className={
                            result.status && result.status < 400 && !result.err
                              ? "text-green-600"
                              : "text-red-500"
                          }
                        >
                          {result.status || "Failed"} · {result.ms} ms
                        </span>
                        <button
                          className={link + " ml-auto"}
                          onClick={() => copy(response)}
                        >
                          <Copy size={14} />
                          Copy response
                        </button>
                      </>
                    )}
                  </div>
                  <pre className="min-h-40 max-h-[55vh] resize-y overflow-auto whitespace-pre-wrap break-words md:whitespace-pre md:break-normal md:min-h-[22vh] rounded-xl bg-zinc-950 p-4 text-xs text-green-200">
                    {busy
                      ? "Sending…"
                      : (response ?? "Send a request to see the response.")}
                  </pre>
                  <details>
                    <summary className="cursor-pointer font-semibold">
                      History ({history.length})
                    </summary>
                    {history.map((entry, i) => (
                      <p className="mt-2 text-xs" key={i}>
                        {entry}
                      </p>
                    ))}
                  </details>
                </>
              )}
            </div>
          </SplitWorkspace>
        </div>
        <PushHistory redact={(value) => protectedPreview(value, token)} />
      </Card>
    </VariableContext.Provider>
  );
}
