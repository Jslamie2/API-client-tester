import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import "../server/sqlite.ts";
import { activeSession, sessionId } from "../server/database.ts";
import { POST, DELETE, PATCH } from "../server/session.ts";
import { GET, PUT } from "../server/workspace.ts";

test("SQLite restores saved data, isolates workspaces and rejects stale updates", async () => {
  const cwd = process.cwd();
  const folder = mkdtempSync(join(tmpdir(), "dw-sqlite-"));
  const original = process.env.DW_ALLOWED_USERNAMES;
  const previousDir = process.env.DW_DATA_DIR;
  process.env.DW_DATA_DIR = folder;
  process.chdir(folder);
  try {
    const key = crypto.randomUUID();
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
    const read = (id = key) =>
      new Request("http://localhost/api/workspace", {
        headers: { cookie, "X-Workspace": id },
      });
    const save = (revision, env) =>
      PUT(
        new Request("http://localhost/api/workspace", {
          method: "PUT",
          headers: {
            cookie,
            "X-Workspace": key,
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
    assert.equal((await GET(read(""))).status, 400);
    assert.equal(await (await GET(read())).json(), null);
    assert.equal((await save(0, "id=1")).status, 204);
    assert.equal((await save(1, "id=2")).status, 204);
    assert.equal((await save(1, "id=stale")).status, 409);
    assert.equal((await save(0, "id=stale")).status, 409);
    assert.equal(await (await GET(read(crypto.randomUUID()))).json(), null);
    const reopened = await import("../server/workspace.ts?reopen");
    assert.deepEqual(await (await reopened.GET(read())).json(), {
      env: "id=2",
      revision: 2,
      paths: [],
      imports: [],
    });
    process.env.DW_ALLOWED_USERNAMES = "TesterB";
    assert.equal((await GET(read())).status, 401);
    process.env.DW_ALLOWED_USERNAMES = "TesterA";
    const now = Date.now;
    const start = now();
    try {
      const timed = await login(names[1]);
      const timedCookie = timed.headers.get("set-cookie").split(";")[0];
      const req = new Request("http://localhost/api/workspace", {
        headers: { cookie: timedCookie, "X-Workspace": key },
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
      Date.now = () => start + 9 * 60000;
      assert.equal((await touch()).status, 204);
      Date.now = () => start + 19 * 60000 - 1;
      assert.equal((await GET(req)).status, 200);
      Date.now = () => start + 19 * 60000;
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
