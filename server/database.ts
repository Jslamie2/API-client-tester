import { idleTimeoutMs } from "../lib/sessionTiming.ts";
import { createHash, randomBytes } from "node:crypto";

// The Node.js server uses a SQLite file (sqlite.ts) and the Cloudflare Worker
// uses a Durable Object (worker.ts). Both run the same SQL through this interface.
type Row = Record<string, unknown>;
export type Database = {
  maxWorkspaceBytes: number;
  get(sql: string, ...values: (string | number)[]): Promise<Row | undefined>;
  /** Resolves to whether any row changed. */
  run(sql: string, ...values: (string | number)[]): Promise<boolean>;
};
let current: Database | undefined;
export function useDatabase(database: Database) {
  current = database;
}
export function database() {
  if (!current) throw new Error("No database is configured.");
  return current;
}

export const cookieName = "dw_session";
export const lifetime = 8 * 3600;
const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
function allowedUsers() {
  return (process.env.DW_ALLOWED_USERNAMES ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}
export const hasAllowedUsers = () => allowedUsers().length > 0;
export function isAllowedUser(username: string) {
  return allowedUsers().includes(username);
}

export async function ownerForLogin(name: string) {
  const row = await database().get(
    "SELECT owner FROM login_names WHERE digest=?",
    digest(name),
  );
  return row && isAllowedUser(String(row.owner)) ? String(row.owner) : null;
}

async function enrolled(owner: string) {
  return !!(await database().get(
    "SELECT 1 FROM login_names WHERE owner=? LIMIT 1",
    owner,
  ));
}

export async function startSetup(owner: string) {
  if (!isAllowedUser(owner) || (await enrolled(owner))) return null;
  const db = database();
  const setupId = randomBytes(32).toString("hex");
  const names = Array.from(
    { length: 5 },
    () => "dw-" + randomBytes(16).toString("base64url"),
  );
  await db.run("DELETE FROM pending_setup WHERE expires<=?", Date.now());
  await db.run(
    "INSERT INTO pending_setup(digest,owner,names,expires) VALUES (?,?,?,?)",
    digest(setupId),
    owner,
    JSON.stringify(names.map(digest)),
    Date.now() + 10 * 60 * 1000,
  );
  return { names, setupId };
}

export async function finishSetup(setupId: string) {
  const db = database();
  const id = digest(setupId);
  const pending = await db.get(
    "SELECT owner FROM pending_setup WHERE digest=? AND expires>?",
    id,
    Date.now(),
  );
  const owner = String(pending?.owner ?? "");
  if (!pending || !isAllowedUser(owner)) return null;
  // One statement activates the whole batch, so two open setup tabs cannot
  // both succeed.
  const added = await db.run(
    `INSERT INTO login_names(digest,owner)
     SELECT names.value, setup.owner
     FROM pending_setup AS setup, json_each(setup.names) AS names
     WHERE setup.digest=? AND setup.expires>?
       AND NOT EXISTS (SELECT 1 FROM login_names WHERE owner=setup.owner)`,
    id,
    Date.now(),
  );
  if (!added) return null;
  await db.run("DELETE FROM pending_setup WHERE owner=?", owner);
  await db.run("DELETE FROM sessions WHERE username=?", owner);
  return issueSession(owner);
}

export async function issueSession(username: string) {
  const db = database();
  const id = randomBytes(32).toString("hex");
  const now = Date.now();
  await db.run(
    "DELETE FROM sessions WHERE expires<=? OR last_active<=?",
    now,
    now - idleTimeoutMs,
  );
  await db.run(
    "INSERT INTO sessions(digest,username,expires,last_active) VALUES(?,?,?,?)",
    digest(id),
    username,
    now + lifetime * 1000,
    now,
  );
  return id;
}
export function sessionId(request: Request) {
  return request.headers
    .get("cookie")
    ?.match(/(?:^|;\s*)dw_session=([a-f0-9]{64})(?:;|$)/)?.[1];
}
export async function activeSession(id?: string) {
  if (!id) return null;
  const now = Date.now();
  const row = await database().get(
    "SELECT username, expires, last_active FROM sessions WHERE digest=? AND expires>? AND last_active>?",
    digest(id),
    now,
    now - idleTimeoutMs,
  );
  if (
    !row ||
    !isAllowedUser(String(row.username)) ||
    !(await enrolled(String(row.username)))
  )
    return null;
  const expires = Number(row.expires);
  return {
    expires,
    remainingMs: Number(row.last_active) + idleTimeoutMs - now,
    absoluteMs: expires - now,
  };
}

export async function recordActivity(
  id: string | undefined,
  expires: number,
  delay: number,
) {
  if (!id || (await activeSession(id))?.expires !== expires) return false;
  const now = Date.now();
  return database().run(
    "UPDATE sessions SET last_active=max(last_active,?) WHERE digest=? AND expires>? AND last_active>?",
    now - delay,
    digest(id),
    now,
    now - idleTimeoutMs,
  );
}
export async function revoke(id?: string) {
  if (id)
    await database().run("DELETE FROM sessions WHERE digest=?", digest(id));
}
