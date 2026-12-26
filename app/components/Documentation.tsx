import {
  bearerRequirement,
  isSubscriptionRequest,
} from "../../lib/browserPush";
import { useState } from "react";
import { BookOpen, ExternalLink, Pencil, Play, Search } from "lucide-react";
import {
  guideFor,
  inCollection,
  inputs,
  rootOf,
  type Guide,
} from "../../lib/documentation";
import { mask, type Draft } from "../../lib/client";
import { Btn } from "./shared";

export type DocsLocation = { collection: string; index: number };
const control =
  "block w-full rounded-lg border border-zinc-200 bg-white p-2 text-sm dark:border-zinc-700 dark:bg-zinc-900";
const link =
  "inline-flex items-center gap-2 text-sm font-semibold text-blue-600 dark:text-blue-400";
const heading =
  "text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400";
const fields = {
  summary: "Overview",
  setup: "How to test",
  verify: "What to verify",
  responses: "Responses and error cases",
};
const errors =
  "Check the status and response below. For 400 or 422, review the inputs and encoding. For 401 or 403, check credentials and permissions. For 404, check the host, path and identifiers.";
export function docsLink(collection: string, index: number) {
  return (
    "/tester?" +
    new URLSearchParams({ documentation: collection, endpoint: String(index) })
  );
}
export function DocsTab({
  folders,
  requests,
  d,
  index,
  save,
  status,
  token,
}: {
  folders: string[];
  requests: Draft[];
  d: Draft;
  index: number;
  save: (guide: Guide) => void;
  status: string;
  token: string;
}) {
  const roots = folders.filter(
    (f) => rootOf(f) === f && requests.some((r) => inCollection(r, f)),
  );
  const [choice, setChoice] = useState(rootOf(d.folder));
  const collection = roots.includes(choice) ? choice : roots[0];
  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-4 dark:border-blue-950 dark:bg-blue-950/30">
        <label className="font-semibold">
          Collection documentation
          <select
            value={collection || ""}
            disabled={!collection}
            onChange={(e) => setChoice(e.target.value)}
            className={control + " mt-2"}
          >
            {!collection && (
              <option value="">Add an endpoint to a collection first</option>
            )}
            {roots.map((f) => (
              <option key={f} value={f}>
                {f} · {requests.filter((r) => inCollection(r, f)).length}{" "}
                endpoints
              </option>
            ))}
          </select>
        </label>
        {collection &&
          (status === "Saving…" ? (
            <p className="mt-3">Saving collection…</p>
          ) : (
            <a
              className={link + " mt-3"}
              target="_blank"
              rel="noopener noreferrer"
              href={docsLink(
                collection,
                collection === rootOf(d.folder) ? index : -1,
              )}
            >
              <BookOpen size={16} />
              View documentation <ExternalLink size={14} />
            </a>
          ))}
      </div>
      <h3 className="font-bold">
        Current endpoint · {d.name || "New endpoint"}
      </h3>
      {index < 0 && (
        <p>
          Use Add to collection after saving the documentation to keep it with
          this request.
        </p>
      )}
      <GuideText request={d} save={save} token={token} />
    </div>
  );
}
export function GuideText({
  request,
  save,
  token,
}: {
  request: Draft;
  save: (guide: Guide) => void;
  token: string;
}) {
  const [editing, setEditing] = useState(false);
  const guide = guideFor(request);
  if (editing)
    return (
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const read = (key: string) =>
            mask(String(data.get(key) ?? "").trim(), token);
          save({
            summary: read("summary"),
            setup: read("setup"),
            verify: read("verify"),
            responses: read("responses"),
          });
          setEditing(false);
        }}
      >
        <p className="text-xs text-zinc-500">
          Use placeholders for credentials and personal data. Notes are saved
          with the request.
        </p>
        {Object.entries(fields).map(([key, label]) => (
          <label className="block font-semibold" key={key}>
            {label}
            <textarea
              name={key}
              rows={3}
              className={control + " mt-1 font-normal"}
              defaultValue={guide[key as keyof Guide]}
              placeholder={
                key === "responses"
                  ? "Document example statuses and response fields"
                  : label
              }
            />
          </label>
        ))}
        <div className="flex flex-wrap gap-3">
          <button className="rounded-lg bg-dw-burgundy px-3 py-2 font-semibold text-white">
            Save documentation
          </button>
          <button type="button" onClick={() => setEditing(false)}>
            Cancel
          </button>
        </div>
      </form>
    );
  return (
    <div className="space-y-4">
      <button className={link} onClick={() => setEditing(true)}>
        <Pencil size={14} />
        Edit documentation
      </button>
      {Object.entries(fields).map(([key, label]) => (
        <section key={key}>
          <h4 className={heading}>{label}</h4>
          <p className="mt-1 whitespace-pre-wrap break-words leading-relaxed">
            {mask(
              guide[key as keyof Guide] ||
                (key === "responses" ? errors : "No notes yet."),
              token,
            )}
          </p>
        </section>
      ))}
    </div>
  );
}
export function DocsNavigation({
  requests,
  collection,
  index,
  select,
  busy,
  colors,
}: {
  requests: Draft[];
  collection: string;
  index: number;
  select: (i: number) => void;
  busy: boolean;
  colors: Record<string, string>;
}) {
  const [search, setSearch] = useState("");
  const folders = new Map<string, number[]>();
  requests.forEach((r, i) => {
    if (
      !inCollection(r, collection) ||
      ![r.folder, r.name, r.method, r.url]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase())
    )
      return;
    if (!folders.has(r.folder)) folders.set(r.folder, []);
    folders.get(r.folder)!.push(i);
  });
  return (
    <aside className="min-w-0 bg-zinc-50 dark:bg-zinc-950">
      <div className="flex items-center gap-2 bg-black p-4 font-bold text-white">
        <BookOpen size={18} />
        <span className="break-all">{collection}</span>
      </div>
      <div className="space-y-3 p-3">
        <a href="/tester" className={link}>
          ← API tester
        </a>
        <label className="relative block">
          <Search size={16} className="absolute left-3 top-3 text-zinc-400" />
          <input
            type="search"
            className={control + " pl-9"}
            placeholder="Find endpoint"
            aria-label="Find endpoint"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <nav className="max-h-48 overflow-y-auto md:max-h-[70vh]">
          {!folders.size && <p>No matching endpoints.</p>}
          {[...folders].map(([folder, indices]) => (
            <details key={folder} open className="mb-3">
              <summary className="cursor-pointer break-words py-1 font-bold">
                {folder.split(" / ").slice(1).join(" / ") || "Overview"}
              </summary>
              {indices.map((i) => (
                <button
                  key={i}
                  disabled={busy}
                  aria-pressed={i === index}
                  onClick={() => select(i)}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-zinc-200 aria-pressed:bg-blue-100 dark:hover:bg-zinc-800 dark:aria-pressed:bg-blue-950"
                >
                  <b
                    className={
                      "w-14 shrink-0 text-xs " + colors[requests[i].method]
                    }
                  >
                    {requests[i].method}
                  </b>
                  <span className="break-words min-w-0">
                    {requests[i].name}
                  </span>
                </button>
              ))}
            </details>
          ))}
        </nav>
      </div>
    </aside>
  );
}
export function Article({
  request,
  sample,
  save,
  token,
  tryIt,
  testing,
  color,
}: {
  request: Draft;
  sample: Draft;
  save: (guide: Guide) => void;
  token: string;
  tryIt: () => void;
  testing: boolean;
  color: string;
}) {
  const rows = inputs(sample);
  const auth = bearerRequirement(request);
  const encoding =
    sample.mode === "binary"
      ? "Binary file"
      : !sample.body
        ? "No body"
        : sample.mode === "raw"
          ? "JSON"
          : sample.mode === "formdata"
            ? "Multipart form data"
            : "URL encoded";
  return (
    <article className="space-y-5 [overflow-wrap:anywhere]">
      <header>
        <p className={heading}>{request.folder}</p>
        <h2 className="mt-1 text-2xl font-bold">{request.name}</h2>
      </header>
      <div className="flex flex-wrap items-center gap-3 rounded-xl bg-zinc-100 p-3 dark:bg-zinc-800">
        <b className={color}>{request.method}</b>
        <code className="min-w-0 flex-1">{sample.url}</code>
        <Btn variant="green" onClick={tryIt}>
          <Play size={14} />
          {testing ? "Hide test" : "Try it"}
        </Btn>
      </div>
      {auth && (
        <section className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100">
          <h3 className="font-bold">Before testing · Bearer token required</h3>
          <p className="mt-1">
            {auth.variable ? (
              <>
                Sign in to the API first. In Try it, choose Set access token and
                paste the access token from the login response into{" "}
                <code>{"{{" + auth.variable + "}}"}</code>. The tester adds the
                Bearer prefix.{" "}
                {isSubscriptionRequest(request)
                  ? "Then open Body and generate the browser subscription."
                  : ""}
              </>
            ) : (
              "Open Try it and check the bearer credential in Headers before sending."
            )}
          </p>
        </section>
      )}
      <GuideText request={request} save={save} token={token} />
      {isSubscriptionRequest(request) && (
        <section className="rounded-xl border border-blue-100 bg-blue-50/60 p-4 dark:border-blue-950 dark:bg-blue-950/30">
          <h3 className="font-bold">Browser setup for DashWisely Web API</h3>
          <ol className="mt-2 list-decimal space-y-1 pl-5">
            <li>
              Use HTTPS or localhost and set the Web API bearer token. Open Try
              it → Body.
            </li>
            <li>
              Click Generate Browser Subscription and allow notifications. The
              service worker and browser create the endpoint and keys using the
              server’s public VAPID key.
            </li>
            <li>
              Review the private JSON and click Send. Check for HTTP 200 before
              submitting an order with the same device ID.
            </li>
            <li>
              Keep this tab open for Notification history. Reset Browser
              Subscription removes the real backend and browser registrations.
            </li>
          </ol>
        </section>
      )}
      {!auth && (
        <section>
          <h3 className="font-bold">Authorization</h3>
          <p className="mt-1">
            {request.headers.some(
              (h) => !h.disabled && /^authorization$/i.test(h.key),
            )
              ? "The saved Authorization header takes precedence. Set its value under Headers."
              : "No explicit Authorization header. The tester adds a bearer token if one is set under Auth. Check whether the server requires it."}
          </p>
        </section>
      )}
      <section>
        <h3 className="font-bold">Request inputs · {encoding}</h3>
        <p className="my-2 text-xs text-zinc-500 dark:text-zinc-400">
          Based on the saved request. Field types describe examples. Required
          fields and response schemas depend on the server.
        </p>
        {!!rows.length && (
          <table className="w-full table-fixed text-left text-xs sm:text-sm">
            <thead>
              <tr>
                <th className="w-[30%]">Name</th>
                <th className="w-[25%]">Source</th>
                <th>Usage</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={i} className="border-t align-top dark:border-zinc-700">
                  <td className="py-2 pr-2 font-mono text-blue-600 dark:text-blue-300">
                    {row.name}
                  </td>
                  <td className="py-2 pr-2">{row.kind}</td>
                  <td className="py-2">{row.hint}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {sample.body && (
        <section>
          <h3 className="mb-2 font-bold">Example body</h3>
          <pre className="overflow-auto whitespace-pre-wrap rounded-xl bg-zinc-950 p-4 text-xs leading-5 text-green-200">
            {sample.mode === "raw"
              ? sample.body
              : JSON.parse(sample.body)
                  .filter((r: { disabled?: boolean }) => !r.disabled)
                  .map(
                    (r: { key: string; type?: string; value: string }) =>
                      r.key +
                      " = " +
                      (r.type === "file" ? "[choose file]" : r.value),
                  )
                  .join("\n")}
          </pre>
        </section>
      )}
      <section
        id="test-endpoint"
        className="scroll-mt-28 space-y-2 rounded-xl border border-emerald-300 p-4 dark:border-emerald-900"
      >
        <h3 className="font-bold">Test this endpoint</h3>
        <p>
          Click Try it, set the blue variables and check the host, headers and
          body. Send makes a real request and can change server data. Compare
          the response and timing with the checks above. Test edits stay in this
          tab.
        </p>
        <Btn variant="green" onClick={tryIt}>
          {testing ? "Close test" : "Try it now"}
        </Btn>
      </section>
    </article>
  );
}
