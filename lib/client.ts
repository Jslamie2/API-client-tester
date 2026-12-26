import { jsonTemplate, renderJson } from "./jsonBody.ts";
export const methods = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
];
export type Pair = {
  key: string;
  value: string;
  type?: string;
  disabled?: boolean;
};
export type Uploads = Record<string, File | undefined>;
export type Draft = {
  // Set when the request is saved to the workspace.
  id?: string;
  documentation?: Partial<import("./documentation").Guide>;
  name: string;
  folder: string;
  method: string;
  url: string;
  headers: Pair[];
  params?: Pair[];
  body: string;
  mode: "raw" | "urlencoded" | "formdata" | "binary";
  // Bodies of the other formats, so switching format never discards one.
  bodies?: Partial<Record<Draft["mode"], string>>;
};
export function newRequest(name = "", url = "", folder = ""): Draft {
  return {
    name,
    url,
    folder,
    method: "GET",
    headers: [],
    mode: "raw",
    body: "",
  };
}

export function mask(text: string, token: string) {
  if (token)
    for (const value of new Set([token, encodeURIComponent(token)]))
      text = text.replaceAll(value, "{{token}}");
  return text
    .replace(/\bBearer\s+(?!\{|<token>)[^\s"',&}]+/gi, "Bearer {{token}}")
    .replace(
      /((?:^|[?&\s"'])[^?&\s"'=:]*token["']?[ \t]*[:=][ \t]*["']?)(?!\{)[^"'\s,&}]+/gi,
      "$1{{token}}",
    );
}
export function sanitize<T>(value: T, token: string): T {
  if (typeof value === "string") return mask(value, token) as T;
  if (Array.isArray(value)) return value.map((v) => sanitize(v, token)) as T;
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, sanitize(v, token)]),
    ) as T;
  return value;
}
// Moves literal tokens into named variables, so each placeholder added to a
// request has its value in the environment. A value that conflicts with an
// existing variable stays literal, so nothing is lost or overwritten.
export function variableVault(env = "") {
  return {
    get env() {
      return env;
    },
    hold(key: string, value: string) {
      const name = key.trim();
      if (
        !name ||
        !value ||
        /[{}=\r\n]/.test(name) ||
        /\{\{|<token>|[\r\n]/.test(value) ||
        value !== value.trim()
      )
        return value;
      const current = environmentValues(env).get(name);
      // Older versions stored {{token}} in place of the value.
      if (current && current !== value && current !== "{{token}}") return value;
      env = setEnvironmentValue(env, name, value);
      return "{{" + name + "}}";
    },
  };
}
type Vault = ReturnType<typeof variableVault>;
function holdText(text: string, vault: Vault) {
  return text
    .replace(
      /\b(Bearer\s+)(?!\{|<token>)([^\s"',;&}]+)/gi,
      (_, prefix, value) => prefix + vault.hold("token", value),
    )
    .replace(
      /((?:^|[?&\s"'])([^?&\s"'=:]*token)["']?[ \t]*[:=][ \t]*["']?)(?![{[])([^"'\s,;&}]+)/gi,
      (all, prefix, name, value) =>
        /^(?:null|true|false|Bearer)$/i.test(value)
          ? all
          : prefix + vault.hold(name, value),
    );
}
function holdUrl(url: string, vault: Vault) {
  const rows = paramsFromUrl(url);
  const next = rows.map((row) =>
    isTokenVariable(row.key)
      ? { ...row, value: vault.hold(row.key, row.value) }
      : row,
  );
  return next.some((row, i) => row.value !== rows[i].value)
    ? withParams(url, next)
    : url;
}

const variablePattern = /\{\{\s*([^{}\n]+?)\s*\}\}/g;

// Include references that have not yet been assigned a value.
export function variableNames(env: string, requests: Draft[]) {
  const names = new Set(environmentValues(env).keys());
  function collect(text: string) {
    for (const [, name] of text.matchAll(variablePattern))
      names.add(name.trim());
  }
  collect(env);
  for (const request of requests) collect(requestText(request));
  return [...names].filter(isVariableName).sort((a, b) => a.localeCompare(b));
}

export function isVariableName(name: string) {
  return !!name && !/[{}=\r\n"\\]/.test(name);
}

// Give every {{name}} in the text its own row in the environment.
export function registerVariables(env: string, text: string) {
  const known = environmentValues(env);
  for (const [, name] of text.matchAll(variablePattern)) {
    // Image placeholders are filled from a file when sending.
    if (known.has(name) || name.includes("=") || /image_base64$/.test(name))
      continue;
    known.set(name, "");
    env = setEnvironmentValue(env, name, "");
  }
  return env;
}
export function requestText(d: Draft) {
  return [
    d.url,
    ...[...d.headers, ...(d.params ?? [])].flatMap((p) => [p.key, p.value]),
    d.body,
  ].join("\n");
}

// The Auth tab and {{token}} share one saved variable.
export function savedToken(env: string) {
  try {
    const value = variableResolver(env, "")("{{token}}");
    return value.includes("{{") ? "" : value;
  } catch {
    return "";
  }
}

type Field = Pair & { enabled?: boolean; disabled?: boolean; type?: string };
function fields(
  list: Field[] = [],
  includeFiles = false,
  vault?: Vault,
): Pair[] {
  const hold = (key: string, value: string) =>
    !vault
      ? value
      : isTokenVariable(key)
        ? holdText(vault.hold(key, value), vault)
        : holdText(value, vault);
  return list
    .filter((v) => v.key && (includeFiles || v.type !== "file"))
    .map((v) => ({
      key: v.key,
      ...(v.enabled === false || v.disabled ? { disabled: true } : {}),
      ...(v.type === "file" ? { type: "file" } : {}),
      value: hold(v.key, String(v.value ?? "")),
    }));
}
export function paramsFromUrl(url: string): Pair[] {
  const query = url.split("#", 1)[0].split(/\?(.*)/)[1];
  return Array.from(new URLSearchParams(query), ([key, value]) => ({
    key,
    value,
  }));
}
export function withParams(url: string, rows: Pair[]) {
  const [base, fragment] = url.split(/#(.*)/);
  const path = base.split("?", 1)[0];
  const params = new URLSearchParams();
  for (const row of rows)
    if (row.key && !row.disabled) params.append(row.key, row.value);
  const query = params.toString().replaceAll("%7B", "{").replaceAll("%7D", "}");
  return (
    path +
    (query ? "?" + query : "") +
    (fragment !== undefined ? "#" + fragment : "")
  );
}

// Only convert the web collection's screenshot templates. Other APIs may
// intentionally use JSON at the same relative path.
export function webUploadTemplate(request: Draft): Draft {
  if (
    request.mode !== "raw" ||
    request.method !== "POST" ||
    !/^DashWisely Web API\b/i.test(request.folder)
  )
    return request;
  const path = request.url.split(/[?#]/)[0].replace(/\/$/, "");
  const simultaneous = path.endsWith("/route/add_simultaneous_route");
  if (!simultaneous && !path.endsWith("/route/add_route")) return request;
  const fileKey = simultaneous ? "images" : "image";
  const expected = simultaneous
    ? ["{{image_base64}}", "{{second_image_base64}}"]
    : ["{{image_base64}}"];
  try {
    const data = JSON.parse(
      request.body.replace(/(:\s*)(\{\{(?:latitude|longitude)\}\})/g, '$1"$2"'),
    );
    if (
      JSON.stringify(data[fileKey]) !==
      JSON.stringify(simultaneous ? expected : expected[0])
    )
      return request;
    const rows: Pair[] = [];
    for (const [key, value] of Object.entries(data)) {
      if (key === fileKey) {
        for (const _ of expected) rows.push({ key, type: "file", value: "" });
      } else {
        const text =
          typeof value === "string"
            ? value
            : JSON.stringify(value).replace(
                /"(\{\{(?:latitude|longitude)\}\})"/g,
                "$1",
              );
        rows.push({ key, value: text });
      }
    }
    return {
      ...request,
      mode: "formdata",
      headers: request.headers.filter(
        (h) => h.key.trim().toLowerCase() !== "content-type",
      ),
      body: JSON.stringify(rows, null, 2),
    };
  } catch {
    return request;
  }
}

type Description = string | { content?: string };
type Item = {
  description?: Description;
  name: string;
  item?: Item[];
  request?:
    | string
    | {
        description?: Description;
        url: string | { raw: string; query?: Field[] };
        method: string;
        header?: Field[];
        body?: {
          mode: string;
          raw?: string;
          urlencoded?: Field[];
          formdata?: Field[];
        };
      };
};
export function parseExport(
  data: { values?: Field[]; item?: Item[]; info?: { name: string } },
  vault = variableVault(),
) {
  if (Array.isArray(data.values))
    return {
      env: fields(data.values)
        .filter((row) => !row.disabled)
        .map(({ key, value }) => key + "=" + value.replaceAll(/\r?\n/g, "\\n"))
        .join("\n"),
    };
  if (!Array.isArray(data.item)) throw Error();
  const paths: string[] = [];
  const requests: Draft[] = [];
  function visit(items: Item[], folder: string) {
    paths.push(folder);
    for (const item of items) {
      if (item.item) visit(item.item, folder + " / " + item.name);
      const r =
        typeof item.request === "string"
          ? { url: item.request, method: "GET" }
          : item.request;
      if (!r) continue;
      const url = typeof r.url === "string" ? r.url : r.url?.raw;
      if (!url) continue;
      const params =
        typeof r.url !== "string" && r.url.query?.length
          ? fields(r.url.query, false, vault)
          : undefined;
      const b = r.body,
        mode =
          b?.mode === "file"
            ? "binary"
            : b?.mode === "formdata" || b?.mode === "urlencoded"
              ? b.mode
              : "raw";
      const description = r.description ?? item.description;
      const summary =
        typeof description === "string" ? description : description?.content;
      requests.push({
        ...(typeof summary === "string" && summary.trim()
          ? { documentation: { summary: mask(summary, "") } }
          : {}),
        ...newRequest(
          item.name || url,
          params ? withParams(url, params) : holdUrl(url, vault),
          folder,
        ),
        params,
        method: r.method.toUpperCase(),
        headers: fields(r.header, false, vault),
        mode,
        body:
          mode === "binary"
            ? ""
            : mode === "raw"
              ? holdText(b?.raw ?? "", vault)
              : JSON.stringify(
                  fields(b?.[mode], mode === "formdata", vault),
                  null,
                  2,
                ),
      });
    }
  }
  visit(data.item ?? [], data.info?.name || "Imported");
  return {
    requests: requests.map(webUploadTemplate),
    paths,
  };
}

export function parseCurl(source: string, vault = variableVault()) {
  const words: string[] = [];
  let word = "",
    quote = "";
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === "\\" && quote !== "'") {
      const next = source[++i];
      if (next !== "\n")
        word += quote && !/["\\$`]/.test(next) ? "\\" + next : next;
    } else if (quote) {
      if (c === quote) quote = "";
      else word += c;
    } else if (c === "'" || c === '"') quote = c;
    else if (/\s/.test(c)) {
      if (word) words.push(word);
      word = "";
    } else word += c;
  }
  if (word) words.push(word);
  if (quote || words.shift() !== "curl") throw Error();
  const d = newRequest("Imported cURL", "");
  let method = "";
  while (words.length) {
    const flag = words.shift()!;
    if (flag === "-X" || flag === "--request")
      method = words.shift()!.toUpperCase();
    else if (flag === "-H" || flag === "--header") {
      const h = words.shift()!,
        i = h.indexOf(":");
      if (i < 1) throw Error();
      d.headers.push({
        key: h.slice(0, i).trim(),
        value: h
          .slice(i + 1)
          .trim()
          .replace(/^Bearer <token>$/i, "Bearer {{token}}"),
      });
    } else if (["-d", "--data", "--data-raw"].includes(flag))
      d.body = words.shift()!;
    else if (flag === "--url") d.url = words.shift()!;
    else if (flag.startsWith("-")) throw Error();
    else d.url = flag;
  }
  d.method = method || (d.body ? "POST" : "GET");
  if (!d.url || !methods.includes(d.method)) throw Error();
  d.url = holdUrl(d.url, vault);
  d.headers = fields(d.headers, false, vault);
  d.body = holdText(d.body, vault);
  return d;
}

export function environmentValues(env: string) {
  const vars = new Map<string, string>();
  for (const line of env.split("\n")) {
    const i = line.indexOf("=");
    if (i > 0) vars.set(line.slice(0, i).trim(), line.slice(i + 1).trim());
  }
  return vars;
}

export function setEnvironmentValue(env: string, key: string, value: string) {
  const lines = env.split("\n");
  const entry = key + "=" + value;
  for (let i = lines.length - 1; i >= 0; i--) {
    const sep = lines[i].indexOf("=");
    if (sep > 0 && lines[i].slice(0, sep).trim() === key) {
      lines[i] = entry;
      return lines.join("\n");
    }
  }
  return env + (env && !env.endsWith("\n") ? "\n" : "") + entry;
}

// Only offer generators for client-created values. Credentials, resource IDs
// and browser subscription keys require their actual issuing service.
export function localGenerator(name: string) {
  const key = name.trim().replace(/[-_]/g, "").toLowerCase();
  switch (key) {
    case "deviceid":
    case "clientrequestid":
    case "xrequestid":
    case "correlationid":
    case "xcorrelationid":
    case "idempotencykey":
    case "randomuuid":
      return "uuid";
    case "randomtoken":
      return "token";
    default:
      return undefined;
  }
}

export function generateLocalValue(name: string) {
  const kind = localGenerator(name);
  if (kind === "uuid") return crypto.randomUUID();
  if (kind === "token")
    return Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
  throw new Error("This value must come from its issuer.");
}

export const isTokenVariable = (name: string) => /token$/i.test(name);

function variableResolver(
  env: string,
  token: string,
  onMissing?: (name: string) => void,
) {
  const vars = environmentValues(env);
  let budget = 8 * 1024 * 1024;
  function resolve(value: string, trail: string[] = []): string {
    return value.replace(/\{\{\s*([^{}\n]+?)\s*\}\}/g, (all, name: string) => {
      const secret = isTokenVariable(name);
      const own = vars.get(name);
      const raw =
        secret && !localGenerator(name) && (!own || own === "{{" + name + "}}")
          ? token
          : own;
      if (!raw || trail.includes(name) || trail.length >= 8) {
        onMissing?.(name);
        return all;
      }
      budget -= raw.length;
      if (budget < 0) throw new Error("Variable expansion exceeds 8 MiB");
      if (raw !== token && raw.includes("{{"))
        return resolve(raw, [...trail, name]);
      return raw;
    });
  }
  return resolve;
}

export function missingVariables(
  d: Draft,
  env: string,
  token: string,
  files: Uploads = {},
) {
  const missing = new Set<string>();
  const check = variableResolver(env, token, (key) => missing.add(key));
  function rows(pairs: Pair[]) {
    for (const pair of pairs) {
      if (pair.disabled || !pair.key.trim()) continue;
      check(pair.key);
      if (pair.type !== "file") check(pair.value);
    }
  }
  check(d.url);
  rows(d.headers);
  if (!["GET", "HEAD"].includes(d.method)) {
    if (d.mode === "raw") {
      if (!d.body.trim()) return [...missing];
      const source = jsonTemplate(d.body).clean.replace(
        /\{\{\s*image_base64\s*\}\}/g,
        () => {
          if (!files.image) missing.add("image_base64");
          return "";
        },
      );
      check(source);
    } else if (d.mode !== "binary") rows(JSON.parse(d.body || "[]"));
  }
  return [...missing];
}

export function prepare(
  d: Draft,
  env: string,
  token: string,
  copy = false,
  files: Uploads = {},
  imageBase64?: string,
) {
  const authValue = copy ? "<token>" : token;
  const resolve = variableResolver(copy ? mask(env, token) : env, authValue);
  // Substitute before encoding so an ampersand in a value stays in that field.
  const params =
    d.params ??
    (d.url.split("?").slice(1).join("?").includes("{{")
      ? paramsFromUrl(d.url)
      : undefined);
  const url = params
    ? withParams(
        resolve(withParams(d.url, [])),
        params.map((p) => ({
          ...p,
          key: resolve(p.key),
          value: resolve(p.value),
        })),
      )
    : resolve(d.url);
  const headers = new Headers();
  for (const h of d.headers)
    if (!h.disabled && h.key.trim())
      headers.append(resolve(h.key).trim(), resolve(h.value));
  if (!headers.has("Authorization") && (token || copy))
    headers.set("Authorization", "Bearer " + authValue);
  if (copy && /^Bearer /i.test(headers.get("Authorization") || ""))
    headers.set("Authorization", "Bearer <token>");
  let body: BodyInit | undefined;
  const args = ["curl", "-X", d.method, url];
  if (
    !["GET", "HEAD"].includes(d.method) &&
    (d.body.trim() || d.mode === "binary")
  ) {
    if (d.mode === "binary") {
      const file = files.binary;
      if (!file && !copy) throw new Error("Choose a binary file.");
      body = file;
      if (!headers.has("Content-Type"))
        headers.set("Content-Type", file?.type || "application/octet-stream");
      if (copy) args.push("--data-binary", "@" + (file?.name || "file"));
    } else if (d.mode === "raw") {
      body = renderJson(d.body, (text) =>
        resolve(
          imageBase64
            ? text.replace(/\{\{\s*image_base64\s*\}\}/g, () => imageBase64)
            : text,
        ),
      );

      if (!headers.has("Content-Type"))
        headers.set("Content-Type", "application/json");
    } else {
      const pairs: Pair[] = JSON.parse(d.body);
      const form =
        d.mode === "formdata" ? new FormData() : new URLSearchParams();
      for (const [index, pair] of pairs.entries()) {
        if (pair.disabled || !pair.key.trim()) continue;
        if (form instanceof FormData && pair.type === "file") {
          const file = files[index];
          const key = resolve(pair.key);
          if (copy) args.push("-F", key + "=@" + (file?.name || "file"));
          else if (file) form.append(key, file);
          continue;
        }
        const key = resolve(pair.key),
          value = resolve(pair.value);
        form.append(key, value);
        if (d.mode === "formdata")
          args.push("--form-string", key + "=" + value);
      }
      if (d.mode === "formdata") headers.delete("Content-Type");
      else if (!headers.has("Content-Type"))
        headers.set("Content-Type", "application/x-www-form-urlencoded");
      body = form instanceof URLSearchParams ? form.toString() : form;
    }
    if (typeof body === "string") args.push("--data-raw", body);
  }
  if (copy) {
    headers.forEach((v, k) => args.push("-H", k + ": " + v));
  }
  return {
    url,
    init: { method: d.method, headers, body },
    curl: copy
      ? args
          .map((v, i) =>
            i === 0 ||
            [
              "-X",
              "-H",
              "--data-raw",
              "--form-string",
              "--data-binary",
              "-F",
            ].includes(v)
              ? v
              : "'" + v.replaceAll("'", "'\\''") + "'",
          )
          .join(" ")
      : "",
  };
}
