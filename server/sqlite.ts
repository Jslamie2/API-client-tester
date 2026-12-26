import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { lifetime, useDatabase } from "./database.ts";
import { schema } from "./schema.ts";

// Storage for the Node.js server: one SQLite file on disk.
let connection: DatabaseSync | undefined;
function openFile() {
  if (connection) return connection;
  const dir = process.env.DW_DATA_DIR || join(process.cwd(), "data");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(dir, "dashwisely.sqlite"));
  db.exec("PRAGMA busy_timeout = 3000");
  db.exec(schema);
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

useDatabase({
  maxWorkspaceBytes: 8 * 1024 * 1024,
  async get(sql, ...values) {
    return openFile()
      .prepare(sql)
      .get(...values);
  },
  async run(sql, ...values) {
    const { changes } = openFile()
      .prepare(sql)
      .run(...values);
    return Number(changes) > 0;
  },
});
