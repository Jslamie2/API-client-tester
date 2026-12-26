import { environmentValues, setEnvironmentValue, type Draft } from "./client.ts";

export type Snapshot = { env: string; imports: Draft[]; paths?: string[] };

// Several people edit one workspace, so requests are matched by ID, not position.
export function withIds(rows: Draft[]) {
  return rows.every((row) => row.id)
    ? rows
    : rows.map((row) => (row.id ? row : { ...row, id: crypto.randomUUID() }));
}

function mergeEnv(base: string | undefined, local: string, remote: string) {
  const before = environmentValues(base ?? "");
  const mine = environmentValues(local);
  const theirs = environmentValues(remote);
  // Drop variables someone else deleted, unless this person changed them.
  let env = local
    .split("\n")
    .filter((line) => {
      const i = line.indexOf("=");
      const key = i > 0 ? line.slice(0, i).trim() : "";
      return (
        !key ||
        theirs.has(key) ||
        !before.has(key) ||
        mine.get(key) !== before.get(key)
      );
    })
    .join("\n");
  for (const [key, value] of theirs) {
    const own = mine.get(key);
    const old = before.get(key);
    if (own === undefined) {
      if (old === undefined || old !== value)
        env = setEnvironmentValue(env, key, value);
    } else if (own !== value && own === (old ?? ""))
      env = setEnvironmentValue(env, key, value);
  }
  return env;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const content = (row: Draft) =>
  JSON.stringify(
    Object.entries({ ...row, id: undefined })
      .filter(([, value]) => value !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  );
// Fields that only make sense together.
const groups: (keyof Draft)[][] = [
  ["name"],
  ["folder"],
  ["method"],
  ["url", "params"],
  ["headers"],
  ["mode", "body", "bodies"],
  ["documentation"],
];

function mergeRequest(base: Draft | undefined, local: Draft, remote: Draft) {
  if (!base) return local;
  const merged: Record<string, unknown> = { ...remote };
  for (const keys of groups)
    if (keys.some((key) => !same(local[key], base[key])))
      for (const key of keys) merged[key] = local[key];
  return merged as Draft;
}

function mergeRequests(
  base: Draft[] = [],
  local: Draft[],
  remote: Draft[],
): Draft[] {
  const byId = (rows: Draft[]) =>
    new Map(rows.flatMap((row) => (row.id ? [[row.id, row] as const] : [])));
  const before = byId(base);
  const mine = byId(local);
  const theirs = byId(remote);
  const contents = new Set(remote.map(content));
  const result: Draft[] = [];
  for (const row of remote) {
    const own = row.id ? mine.get(row.id) : undefined;
    const old = row.id ? before.get(row.id) : undefined;
    if (own) result.push(mergeRequest(old, own, row));
    // Deleted here. Keep it only if someone else edited it since.
    else if (!old || !same(old, row)) result.push(row);
  }
  for (const row of local) {
    if (row.id && theirs.has(row.id)) continue;
    const old = row.id ? before.get(row.id) : undefined;
    // Deleted elsewhere. Keep it only if it was edited here since.
    if (old && same(old, row)) continue;
    // Rows saved before IDs existed are matched by their content.
    if (!row.id && contents.has(content(row))) continue;
    result.push(row);
  }
  return result;
}

// Combines unsaved edits with a newer saved workspace. Where both changed the
// same field, the edit being saved wins. base is the version they started from.
export function mergeWorkspace(
  base: Snapshot | undefined,
  local: Snapshot,
  remote: Snapshot,
): Snapshot {
  const paths = remote.paths ?? [];
  const before = base?.paths ?? [];
  const mine = local.paths ?? [];
  return {
    env: mergeEnv(base?.env, local.env, remote.env),
    imports: mergeRequests(base?.imports, local.imports, remote.imports),
    paths: [
      ...paths.filter((path) => mine.includes(path) || !before.includes(path)),
      ...mine.filter((path) => !paths.includes(path) && !before.includes(path)),
    ],
  };
}
