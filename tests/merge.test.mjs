import test from "node:test";
import assert from "node:assert/strict";
import { newRequest } from "../lib/client.ts";
import { mergeWorkspace, withIds } from "../lib/merge.ts";

const row = (name) => newRequest(name, "https://example.org/" + name, "Team");
const state = (env, names = ["a", "b"], paths = ["Team"]) => ({
  env,
  imports: names.map(row),
  paths,
});

test("a save conflict keeps variables from both tabs", () => {
  const base = state("token=old\ncity=Paris\ngone=1\ndropped=1");
  const local = state("token=new\ncity=Paris\ngone=1\nadded=here");
  const remote = state("token=old\ncity=Rome\ndropped=1\nother=there");
  const { env } = mergeWorkspace(base, local, remote);
  assert.deepEqual(env.split("\n"), [
    "token=new",
    "city=Rome",
    "added=here",
    "other=there",
  ]);
  // Both changed it: the tab being used wins.
  assert.equal(
    mergeWorkspace(state("t=1"), state("t=2"), state("t=3")).env,
    "t=2",
  );
  // A name registered without a value must not erase a saved one.
  assert.equal(
    mergeWorkspace(undefined, state("token="), state("token=kept")).env,
    "token=kept",
  );
  assert.equal(mergeWorkspace(base, state("token="), base).env, "token=");
});

test("a save conflict matches requests by ID and keeps both people's edits", () => {
  const item = (id, patch = {}) => ({ ...row(id), id, ...patch });
  const space = (imports, paths = ["Team"]) => ({ env: "", imports, paths });
  const merge = (local, remote) =>
    mergeWorkspace(space([item("a"), item("b")]), space(local), space(remote))
      .imports;
  // Different fields of one request.
  const [both] = merge(
    [item("a", { name: "mine" }), item("b")],
    [item("a", { method: "PUT" }), item("b")],
  );
  assert.deepEqual([both.name, both.method], ["mine", "PUT"]);
  // The same field: the edit being saved wins.
  assert.equal(
    merge([item("a", { name: "mine" })], [item("a", { name: "theirs" })])[0].name,
    "mine",
  );
  const ids = (rows) => rows.map((r) => r.id);
  // Additions from both, with a deletion that shifts positions.
  assert.deepEqual(
    ids(merge([item("a"), item("b"), item("c")], [item("b"), item("d")])),
    ["b", "d", "c"],
  );
  assert.deepEqual(ids(merge([item("b")], [item("a"), item("b")])), ["b"]);
  // Deleted by one person while edited by the other: the edit is kept.
  const edited = item("a", { body: "new" });
  assert.deepEqual(ids(merge([item("b")], [edited, item("b")])), ["a", "b"]);
  assert.deepEqual(ids(merge([edited, item("b")], [item("b")])), ["b", "a"]);
  // Rows from before IDs existed are not duplicated.
  assert.equal(
    mergeWorkspace(undefined, space([row("a")]), space([item("a")])).imports.length,
    1,
  );
  assert.deepEqual(
    mergeWorkspace(
      space([], ["Team", "Gone"]),
      space([], ["Team", "Gone", "Mine"]),
      space([], ["Team", "New"]),
    ).paths,
    ["Team", "New", "Mine"],
  );
  const rows = withIds([row("a"), item("b")]);
  assert.ok(rows[0].id && rows[1].id === "b");
  assert.equal(withIds(rows), rows);
});
