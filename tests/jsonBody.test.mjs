import test from "node:test";
import assert from "node:assert/strict";
import { formatJson, BodySyntaxError, renderJson } from "../lib/jsonBody.ts";
import { missingVariables, newRequest, prepare } from "../lib/client.ts";

test("POST strips commented examples and preserves string values and variable types", () => {
  const body =
    '// {"old":"{{image_base64}}"}\n/* {{unused}} */\n{"url":"https://example.org/*ok*/","label":"x {{label}}","qty":{{qty}},"items":{{items}},"name":{{name}},}';
  const draft = { ...newRequest(), method: "POST", body };
  const env = 'label=a"b\\c\nqty=4\nitems=[true,null]\nname=Anna';
  assert.deepEqual(missingVariables(draft, env, ""), []);
  const { init } = prepare(draft, env, "");
  assert.deepEqual(JSON.parse(init.body), {
    url: "https://example.org/*ok*/",
    label: 'x a"b\\c',
    qty: 4,
    items: [true, null],
    name: "Anna",
  });
  assert.equal(draft.body, body);
  assert.ok(!prepare(draft, env, "", true).curl.includes("unused"));
  assert.equal(JSON.parse(renderJson('"{{field}}"', () => '\n"\t')), '\n"\t');
});
test("malformed templates never reach fetch or expose submitted values in errors", () => {
  for (const body of [
    '{"key":secret}',
    '{"a":1} {"b":2}',
    "// example",
    "{,}",
    "[1,,]",
    '{"bad":{{id}}true}',
  ]) {
    const draft = { ...newRequest(), method: "POST", body };
    assert.throws(
      () => prepare(draft, "", ""),
      (e) => e instanceof BodySyntaxError && !e.message.includes("secret"),
    );
    assert.throws(() => missingVariables(draft, "", ""), BodySyntaxError);
    assert.equal(
      prepare({ ...draft, method: "HEAD" }, "", "").init.body,
      undefined,
    );
  }
});
test("format preserves placeholders, nested objects and exact number literals", () => {
  const body =
    '{"list":[{{count}},{"id":12345678901234567890},],"ok":"{{ok}}"}';
  const output = formatJson(body, true);
  assert.equal(
    output.replace(/\s/g, ""),
    '{"list":[{{count}},{"id":12345678901234567890}],"ok":"{{ok}}","image":"{{image_base64}}"}',
  );
  assert.equal(formatJson(output, true), output);
});
