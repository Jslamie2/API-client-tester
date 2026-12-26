import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import "../server/sqlite.ts";
import { activeSession, database, sessionId } from "../server/database.ts";
import { POST, DELETE, PATCH } from "../server/session.ts";
import { GET, PUT } from "../server/workspace.ts";
import { newRequest } from "../lib/client.ts";

test("SQLite restores saved data, shares one workspace and rejects stale updates", async () => {
  const cwd = process.cwd();
  const folder = mkdtempSync(join(tmpdir(), "dw-sqlite-"));
  const original = process.env.DW_ALLOWED_USERNAMES;
  const previousDir = process.env.DW_DATA_DIR;
  process.env.DW_DATA_DIR = folder;
  process.chdir(folder);
  try {
    const login = (username) =>
      POST(
        new Request("http://localhost/api/session", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ username }),
        }),
      );
    delete process.env.DW_ALLOWED_USERNAMES;
    assert.equal((await login("TesterA")).status, 503);
    process.env.DW_ALLOWED_USERNAMES = " , ";
    assert.equal((await login("TesterA")).status, 503);
    process.env.DW_ALLOWED_USERNAMES = "TesterA, TesterB, ";
    assert.equal((await login("")).status, 403);
    assert.equal((await login("testera")).status, 403);
    assert.equal((await login("Other")).status, 403);
    assert.equal(
      (await GET(new Request("http://localhost/api/workspace"))).status,
      401,
    );
    assert.equal(
      (
        await PUT(
          new Request("http://localhost/api/workspace", { method: "PUT" }),
        )
      ).status,
      401,
    );
    const activate = (setupId, confirmed = true) =>
      POST(
        new Request("http://localhost/api/session", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ setupId, confirmed }),
        }),
      );
    const other = await login("TesterB");
    assert.equal(other.status, 202);
    const first = await login("TesterA");
    assert.equal(first.status, 202);
    assert.equal(first.headers.has("set-cookie"), false);
    assert.equal(first.headers.get("cache-control"), "no-store");
    const { names, setupId } = await first.json();
    assert.equal(new Set(names).size, 5);
    const competing = await (await login("TesterA")).json();
    assert.equal((await login(names[0])).status, 403);
    assert.equal((await activate(setupId, false)).status, 403);
    assert.equal((await activate(setupId)).status, 204);
    assert.equal((await activate(setupId)).status, 409);
    assert.equal((await activate(competing.setupId)).status, 409);
    assert.equal((await login("TesterA")).status, 403);
    assert.equal((await login(competing.names[0])).status, 403);
    for (const alias of names) assert.equal((await login(alias)).status, 204);
    const session = await login(names[0]);
    const cookie = session.headers.get("set-cookie").split(";")[0];
    const read = (headers = {}, as = cookie) =>
      new Request("http://localhost/api/workspace", {
        headers: { cookie: as, "X-Workspace-Version": "2", ...headers },
      });
    const save = (revision, env, as = cookie) =>
      PUT(
        new Request("http://localhost/api/workspace", {
          method: "PUT",
          headers: {
            cookie: as,
            "X-Workspace-Version": "2",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            revision,
            env,
            imports: [],
            token: "excluded",
            history: ["excluded"],
          }),
        }),
      );
    // Pages from before the shared workspace must reload first.
    assert.equal(
      (await GET(read({ "X-Workspace-Version": "" }))).status,
      401,
    );
    assert.equal(await (await GET(read())).json(), null);
    assert.equal((await save(0, "id=1")).status, 204);
    assert.equal((await save(1, "id=2")).status, 204);
    assert.equal((await save(1, "id=stale")).status, 409);
    assert.equal((await save(0, "id=stale")).status, 409);
    assert.equal((await GET(read({ "X-Revision": "2" }))).status, 204);
    assert.equal((await GET(read({ "X-Revision": "1" }))).status, 200);
    const reopened = await import("../server/workspace.ts?reopen");
    assert.deepEqual(await (await reopened.GET(read())).json(), {
      env: "id=2",
      revision: 2,
      paths: [],
      imports: [],
    });
    // A second person sees the same data, and their change reaches the first.
    const setup = await other.json();
    assert.equal((await activate(setup.setupId)).status, 204);
    const second = (await login(setup.names[0])).headers
      .get("set-cookie")
      .split(";")[0];
    assert.equal((await (await GET(read({}, second))).json()).env, "id=2");
    assert.equal((await save(2, "id=3", second)).status, 204);
    assert.equal((await save(2, "id=stale")).status, 409);
    assert.equal((await (await GET(read())).json()).env, "id=3");
    // Separate workspaces from earlier versions are combined, originals kept.
    const row = (name) => ({ ...newRequest(name, "https://a.test/" + name, "T") });
    const insert = (id, revision, value) =>
      database().run(
        "INSERT INTO workspaces(id,revision,payload) VALUES (?,?,?)",
        id,
        revision,
        JSON.stringify(value),
      );
    await insert("one", 9, { env: "id=9\ntoken=t", imports: [row("a"), row("b")] });
    await insert("two", 4, { env: "extra=1", imports: [row("b"), row("c")], paths: ["T"] });
    const [combined, again] = await Promise.all(
      [cookie, second].map(async (as) => (await GET(read({}, as))).json()),
    );
    assert.deepEqual(combined, again);
    assert.deepEqual(combined.env.split("\n").sort(), ["extra=1", "id=3", "token=t"]);
    assert.deepEqual(combined.imports.map((r) => r.name), ["a", "b", "c"]);
    assert.equal(new Set(combined.imports.map((r) => r.id)).size, 3);
    assert.ok(combined.imports.every((r) => r.id));
    assert.equal(
      (await database().get("SELECT count(*) n FROM workspaces WHERE id LIKE 'old:%'")).n,
      2,
    );
    process.env.DW_ALLOWED_USERNAMES = "TesterB";
    assert.equal((await GET(read())).status, 401);
    assert.equal((await GET(read({}, second))).status, 200);
    process.env.DW_ALLOWED_USERNAMES = "TesterA";
    const now = Date.now;
    const start = now();
    try {
      const timed = await login(names[1]);
      const timedCookie = timed.headers.get("set-cookie").split(";")[0];
      const req = new Request("http://localhost/api/workspace", {
        headers: { cookie: timedCookie, "X-Workspace-Version": "2" },
      });
      const { expires } = await activeSession(sessionId(req));
      const touch = () =>
        PATCH(
          new Request("http://localhost/api/session", {
            method: "PATCH",
            headers: {
              cookie: timedCookie,
              "X-Session-Expiry": String(expires),
              "X-Activity-Age": "0",
            },
          }),
        );
      Date.now = () => start + 19 * 60000;
      assert.equal((await touch()).status, 204);
      Date.now = () => start + 39 * 60000 - 1;
      assert.equal((await GET(req)).status, 200);
      Date.now = () => start + 39 * 60000;
      assert.equal((await GET(req)).status, 401);
      assert.equal((await touch()).status, 401);
    } finally {
      Date.now = now;
    }
    await DELETE(read());
    assert.equal((await GET(read())).status, 401);
  } finally {
    if (original === undefined) delete process.env.DW_ALLOWED_USERNAMES;
    else process.env.DW_ALLOWED_USERNAMES = original;
    if (previousDir === undefined) delete process.env.DW_DATA_DIR;
    else process.env.DW_DATA_DIR = previousDir;
    process.chdir(cwd);
  }
});
