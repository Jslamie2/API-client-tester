// Tables for both the SQLite file and the Cloudflare Durable Object.
export const schema = `
CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY,
  revision INTEGER NOT NULL,
  payload TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  digest TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  expires INTEGER NOT NULL,
  last_active INTEGER NOT NULL DEFAULT 0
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
);
`;
