import { idleTimeoutMs } from "../lib/sessionTiming.ts";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

let connection: DatabaseSync | undefined;
export function database() {
  if (connection) return connection;
  const dir = process.env.DW_DATA_DIR || join(process.cwd(), "data");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(dir, "dashwisely.sqlite"));
  db.exec(`PRAGMA busy_timeout = 3000;
 CREATE TABLE IF NOT EXISTS workspaces (
   id TEXT PRIMARY KEY,
   revision INTEGER NOT NULL,
   payload TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS sessions (
   digest TEXT PRIMARY KEY,
   username TEXT NOT NULL,
   expires INTEGER NOT NULL
 );
 CREATE TABLE IF NOT EXISTS login_names (
   digest TEXT PRIMARY KEY,
   owner TEXT NOT NULL
 );
 CREATE INDEX IF NOT EXISTS login_owner ON login_names(owner);
 CREATE TABLE IF NOT EXISTS pending_setup (
   digest TEXT PRIMARY KEY,
   owner TEXT NOT NULL,
   names TEXT NOT NULL,
   expires INTEGER NOT NULL
 )`);
  // Upgrade databases created before sessions tracked idle time.
  db.exec("BEGIN IMMEDIATE");
  try {
    if (
      !db
        .prepare("PRAGMA table_info(sessions)")
        .all()
        .some((c) => c.name === "last_active")
    ) {
      db.exec(
        "ALTER TABLE sessions ADD COLUMN last_active INTEGER NOT NULL DEFAULT 0",
      );
      db.prepare("UPDATE sessions SET last_active=expires-?").run(
        lifetime * 1000,
      );
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  connection = db;
  return db;
}

export const cookieName = "dw_session";
export const lifetime = 8 * 3600;
const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export function isAllowedUser(username: string) {
  return (
    !!username &&
    (process.env.DW_ALLOWED_USERNAMES ?? "")
      .split(",")
      .some((entry) => entry.trim() === username)
  );
}

export function ownerForLogin(name: string) {
  const row = database()
    .prepare("SELECT owner FROM login_names WHERE digest=?")
    .get(digest(name));
  return row && isAllowedUser(String(row.owner)) ? String(row.owner) : null;
}

function enrolled(owner: string) {
  return !!database()
    .prepare("SELECT 1 FROM login_names WHERE owner=? LIMIT 1")
    .get(owner);
}

export function startSetup(owner: string) {
  if (!isAllowedUser(owner) || enrolled(owner)) return null;
  const db = database();
  const setupId = randomBytes(32).toString("hex");
  const names = Array.from(
    { length: 5 },
    () => "dw-" + randomBytes(16).toString("base64url"),
  );
  db.prepare("DELETE FROM pending_setup WHERE expires<=?").run(Date.now());
  db.prepare("INSERT INTO pending_setup VALUES (?,?,?,?)").run(
    digest(setupId),
    owner,
    JSON.stringify(names.map(digest)),
    Date.now() + 10 * 60 * 1000,
  );
  return { names, setupId };
}

// Activate one batch atomically. Other open setup tabs cannot replace it.
export function finishSetup(setupId: string) {
  const db = database();
  db.exec("BEGIN IMMEDIATE");
  try {
    const pending = db
      .prepare(
        "SELECT owner,names FROM pending_setup WHERE digest=? AND expires>?",
      )
      .get(digest(setupId), Date.now());
    const owner = String(pending?.owner ?? "");
    if (!pending || !isAllowedUser(owner) || enrolled(owner)) {
      db.exec("ROLLBACK");
      return null;
    }
    const insert = db.prepare("INSERT INTO login_names VALUES (?,?)");
    for (const hash of JSON.parse(String(pending.names)))
      insert.run(hash, owner);
    db.prepare("DELETE FROM pending_setup WHERE owner=?").run(owner);
    db.prepare("DELETE FROM sessions WHERE username=?").run(owner);
    const session = issueSession(owner);
    db.exec("COMMIT");
    return session;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function issueSession(username: string) {
  const db = database();
  const id = randomBytes(32).toString("hex");
  const now = Date.now();
  db.prepare("DELETE FROM sessions WHERE expires<=? OR last_active<=?").run(
    now,
    now - idleTimeoutMs,
  );
  db.prepare(
    "INSERT INTO sessions(digest,username,expires,last_active) VALUES(?,?,?,?)",
  ).run(digest(id), username, now + lifetime * 1000, now);
  return id;
}
export function sessionId(request: Request) {
  return request.headers
    .get("cookie")
    ?.match(/(?:^|;\s*)dw_session=([a-f0-9]{64})(?:;|$)/)?.[1];
}
export function activeSession(id?: string) {
  if (!id) return null;
  const now = Date.now();
  const row = database()
    .prepare(
      "SELECT username, expires, last_active FROM sessions WHERE digest=? AND expires>? AND last_active>?",
    )
    .get(digest(id), now, now - idleTimeoutMs);
  if (
    !row ||
    !isAllowedUser(String(row.username)) ||
    !enrolled(String(row.username))
  )
    return null;
  const expires = Number(row.expires);
  return {
    expires,
    remainingMs: Number(row.last_active) + idleTimeoutMs - now,
    absoluteMs: expires - now,
  };
}

export function recordActivity(
  id: string | undefined,
  expires: number,
  delay: number,
) {
  if (!id || activeSession(id)?.expires !== expires) return false;
  const now = Date.now();
  return (
    database()
      .prepare(
        "UPDATE sessions SET last_active=max(last_active,?) WHERE digest=? AND expires>? AND last_active>?",
      )
      .run(now - delay, digest(id), now, now - idleTimeoutMs).changes === 1
  );
}
export function revoke(id?: string) {
  if (id)
    database().prepare("DELETE FROM sessions WHERE digest=?").run(digest(id));
}
