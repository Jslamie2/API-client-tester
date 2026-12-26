import { useDatabase } from "./database.ts";
import { relayPath } from "../lib/relay.ts";
import { relay } from "./relay.ts";
import { handleApi } from "./routes.ts";
import { schema } from "./schema.ts";

// The parts of Cloudflare's Durable Object API used here.
type Value = string | number;
type Cursor = {
  toArray(): Record<string, unknown>[];
  rowsWritten: number;
};
type State = {
  storage: { sql: { exec(sql: string, ...values: Value[]): Cursor } };
};
type Stub = { fetch(request: Request): Promise<Response> };
type Env = { STORE: { getByName(name: string): Stub } };

// One Durable Object holds the app's SQLite database. Cloudflare creates it on
// the first request and keeps its data across deployments.
export class Store {
  constructor({ storage }: State) {
    storage.sql.exec(schema);
    useDatabase({
      // Cloudflare allows 2 MB per row.
      maxWorkspaceBytes: 1_900_000,
      async get(sql, ...values) {
        return storage.sql.exec(sql, ...values).toArray()[0];
      },
      async run(sql, ...values) {
        const cursor = storage.sql.exec(sql, ...values);
        cursor.toArray();
        return cursor.rowsWritten > 0;
      },
    });
  }
  fetch(request: Request) {
    return handleApi(request);
  }
}

// Runs for /api/ only. Cloudflare serves the built app from dist by itself.
export default {
  async fetch(request: Request, env: Env) {
    const store = env.STORE.getByName("main");
    const { origin, pathname } = new URL(request.url);
    if (pathname !== relayPath || request.method !== "POST")
      return store.fetch(request);
    // Only the session check needs the database. Long replies stay outside it.
    const session = await store.fetch(
      new Request(origin + "/api/session", {
        headers: { cookie: request.headers.get("cookie") ?? "" },
      }),
    );
    return session.ok ? relay(request) : new Response(null, { status: 401 });
  },
};
