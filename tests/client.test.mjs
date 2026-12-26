import test from "node:test";
import assert from "node:assert/strict";
import {
  missingVariables,
  variableNames,
  parseExport,
  parseCurl,
  prepare,
  newRequest,
  registerVariables,
  savedToken,
  variableVault,
} from "../lib/client.ts";

test("enabled variables, tokens and equals in values", () => {
  const { env } = parseExport(
    {
      values: [
        { key: "token", value: "fixture" },
        { key: "unused", enabled: false, value: "skip" },
        { key: "param", value: "abc=def" },
      ],
    },
  );
  assert.equal(env, "token=fixture\nparam=abc=def");
});

test("nested collection keeps repeated form fields and skips files", () => {
  for (const mode of ["formdata", "urlencoded"]) {
    const request = {
      method: "POST",
      url: { raw: "{{base_url}}/jobs" },
      body: {
        mode,
        [mode]: [
          { key: "name", value: "{{device_id}}" },
          { key: "name", value: "a+b" },
          { key: "photo", type: "file" },
          { key: "skip", disabled: true },
        ],
      },
    };
    const {
      requests: [draft],
    } = parseExport(
      {
        info: { name: "Team" },
        item: [
          {
            name: "A",
            item: [{ name: "B", item: [{ name: "Create", request }] }],
          },
        ],
      },
    );
    assert.equal(draft.folder, "Team / A / B");
    const { url, init } = prepare(
      draft,
      "base_url=https://example.org\ndevice_id=123",
      "",
    );
    assert.equal(url, "https://example.org/jobs");
    if (mode === "formdata")
      assert.deepEqual(init.body.getAll("name"), ["123", "a+b"]);
    else assert.equal(init.body, "name=123&name=a%2Bb");
  }
});

test("auth and body defaults respect method and explicit headers", () => {
  const draft = { ...newRequest(), method: "POST", body: "{}" };
  for (const method of ["GET", "HEAD"]) {
    const { init } = prepare({ ...draft, method }, "", "fixture");
    assert.equal(init.body, undefined);
    assert.equal(init.headers.get("authorization"), "Bearer fixture");
  }
  const { init } = prepare(
    {
      ...draft,
      headers: [{ key: "authorization", value: "Basic custom" }],
    },
    "",
    "fixture",
  );
  assert.equal(init.headers.get("authorization"), "Basic custom");
  assert.equal(init.headers.get("content-type"), "application/json");
});

test("cURL round trip hides session and preserves JSON", () => {
  const draft = parseCurl(
    `curl -X PATCH 'https://example.org' -H 'Authorization: Bearer fixture' --data-raw '{"label":"two words"}'`,
  );
  assert.ok(!JSON.stringify(draft).includes("fixture"));
  const { curl } = prepare(draft, "", "fixture", true);
  assert.ok(!curl.includes("fixture"));
  assert.match(curl, /Bearer <token>/);
  const next = parseCurl(curl);
  assert.equal(next.method, "PATCH");
  assert.equal(next.body, draft.body);
});

test("new requests are blank and independent", () => {
  const request = newRequest();
  assert.equal(request.url, "");
  assert.equal(request.method, "GET");
  assert.equal(request.body, "");
  request.headers.push({ key: "test", value: "value" });
  assert.deepEqual(newRequest().headers, []);
});

test("multipart import retains file fields and generates a browser boundary", () => {
  const file = new File(["test"], "sample.png", { type: "image/png" });
  const request = {
    method: "POST",
    url: "https://example.org",
    header: [{ key: "Content-Type", value: "multipart/form-data" }],
    body: {
      mode: "formdata",
      formdata: [
        { key: "photo", type: "file", src: "ignored" },
        { key: "title", value: "test" },
      ],
    },
  };
  const {
    requests: [draft],
  } = parseExport({ item: [{ name: "Upload", request }] });
  assert.ok(!draft.body.includes("ignored"));
  const { init } = prepare(draft, "", "", false, { 0: file });
  assert.equal(init.body.get("photo").name, "sample.png");
  assert.equal(init.body.get("title"), "test");
  assert.equal(init.headers.has("Content-Type"), false);
});
test("binary and JSON image bodies use local files without editing the template", () => {
  const binary = new File(["test"], "sample.png", { type: "image/png" });
  const draft = { ...newRequest(), method: "PUT", mode: "binary" };
  const { init } = prepare(draft, "", "", false, { binary });
  assert.equal(init.body, binary);
  assert.equal(init.headers.get("Content-Type"), "image/png");
  const json = { ...draft, mode: "raw", body: '{"photo":"{{image_base64}}"}' };
  assert.equal(
    JSON.parse(prepare(json, "", "", false, {}, "dGVzdA==").init.body).photo,
    "dGVzdA==",
  );
  assert.ok(json.body.includes("{{image_base64}}"));
});

test("manual and imported requests send the same parameters, headers and form data", () => {
  const params = [
    { key: "q", value: "{{term}}" },
    { key: "omit", value: "x", disabled: true },
  ];
  const headers = [
    { key: "X-Client", value: "{{term}}" },
    { key: "X-Ignore", value: "x", disabled: true },
  ];
  const fields = [
    { key: "entry", value: "{{term}}" },
    { key: "skip", value: "x", disabled: true },
  ];
  const url = "{{base_url}}/sample";
  const env = "base_url=https://example.org\nterm=one & two";
  const manual = {
    ...newRequest("Create", url + "?q={{term}}", "New"),
    headers,
    method: "POST",
    mode: "urlencoded",
    body: JSON.stringify(fields),
  };
  const imported = parseExport(
    {
      info: { name: "Imported" },
      item: [
        {
          name: "Create",
          request: {
            method: "POST",
            url: { raw: url, query: params },
            header: headers,
            body: { mode: "urlencoded", urlencoded: fields },
          },
        },
      ],
    },
  ).requests[0];
  assert.deepEqual(imported.params, params);
  assert.deepEqual(imported.headers, headers);
  assert.deepEqual(JSON.parse(imported.body), fields);
  for (const draft of [manual, imported]) {
    const request = prepare(JSON.parse(JSON.stringify(draft)), env, "");
    assert.equal(request.url, "https://example.org/sample?q=one+%26+two");
    assert.equal(request.init.headers.get("X-Client"), "one & two");
    assert.equal(request.init.headers.has("X-Ignore"), false);
    assert.equal(request.init.body, "entry=one+%26+two");
  }
});

test("empty collections and nested folders accept new endpoints", () => {
  const parsed = parseExport(
    { info: { name: "Team" }, item: [{ name: "New folder", item: [] }] },
  );
  assert.deepEqual(parsed.paths, ["Team", "Team / New folder"]);
  assert.equal(parsed.requests.length, 0);
  assert.equal(
    newRequest("Test", "", parsed.paths[1]).folder,
    "Team / New folder",
  );
});

test("web route templates send multipart files while other collections keep JSON", () => {
  for (const simultaneous of [false, true]) {
    const path = simultaneous ? "add_simultaneous_route" : "add_route";
    const key = simultaneous ? "images" : "image";
    const raw =
      '{"device_id":"{{device_id}}","coordinates":{"coords":{"latitude":{{latitude}},"longitude":{{longitude}}}},' +
      (simultaneous
        ? '"images":["{{image_base64}}","{{second_image_base64}}"]'
        : '"image":"{{image_base64}}"') +
      "}";
    const request = {
      method: "POST",
      url: "{{base_url}}/route/" + path,
      body: { mode: "raw", raw },
      header: [{ key: "Content-Type", value: "application/json" }],
    };
    const load = (name) =>
      parseExport({ info: { name }, item: [{ name: path, request }] })
        .requests[0];
    const draft = load("DashWisely Web API v1");
    assert.equal(draft.mode, "formdata");
    assert.equal(load("Other").mode, "raw");
    const files = {
      2: new File(["one"], "one.png"),
      3: new File(["two"], "two.png"),
    };
    const { init } = prepare(
      draft,
      "device_id=test\nlatitude=1\nlongitude=2",
      "",
      false,
      files,
    );
    assert.equal(init.headers.has("Content-Type"), false);
    assert.equal(init.body.get("device_id"), "test");
    assert.deepEqual(JSON.parse(init.body.get("coordinates")), {
      coords: { latitude: 1, longitude: 2 },
    });
    assert.deepEqual(
      init.body.getAll(key).map((f) => f.name),
      simultaneous ? ["one.png", "two.png"] : ["one.png"],
    );
  }
});

test("missing variables follow enabled request fields and ignore unused bodies", () => {
  const d = {
    ...newRequest("Test", "{{root}}?q={{term}}"),
    method: "POST",
    headers: [
      { key: "Authorization", value: "Bearer {{token}}" },
      { key: "{{name}}", value: "{{term}}" },
      { key: "off", value: "{{unused}}", disabled: true },
    ],
    body: '{"id":{{id}},"value":"{{term}}"}',
  };
  const env = "root={{host}}/v1\nterm=one";
  assert.deepEqual(missingVariables(d, env, ""), [
    "host",
    "token",
    "name",
    "id",
  ]);
  for (const method of ["HEAD", "GET"])
    assert.deepEqual(missingVariables({ ...d, method }, env, "fixture"), [
      "host",
      "name",
    ]);
  for (const mode of ["urlencoded", "formdata"]) {
    const body = JSON.stringify([
      { key: "{{key}}", value: "{{field}}" },
      { key: "skip", value: "{{no}}", disabled: true },
    ]);
    assert.deepEqual(missingVariables({ ...d, mode, body }, env, "fixture"), [
      "host",
      "name",
      "key",
      "field",
    ]);
  }
  const values = env + "\nhost=https://example.org\nname=X-Example\nid=7";
  assert.deepEqual(missingVariables(d, values, "fixture"), []);
  const req = prepare(d, values, "fixture");
  assert.equal(req.init.headers.get("Authorization"), "Bearer fixture");
  assert.equal(req.url, "https://example.org/v1?q=one");
  assert.equal(JSON.parse(req.init.body).id, 7);
  assert.ok(!prepare(d, values, "fixture", true).curl.includes("fixture"));
});

test("placeholders added on import keep their values in the environment", () => {
  const vault = variableVault("token=\nid=1");
  const draft = parseCurl(
    `curl 'https://example.org/?access_token=a%2Bb&q=1' -H 'Authorization: Bearer main' -H 'X-Token: x9' --data-raw '{"refresh_token":"r1","push_token":null}'`,
    vault,
  );
  for (const secret of ["a%2Bb", "main", "x9", "r1"])
    assert.ok(!JSON.stringify(draft).includes(secret));
  assert.equal(savedToken(vault.env), "main");
  assert.deepEqual(vault.env.split("\n"), [
    "token=main",
    "id=1",
    "access_token=a+b",
    "X-Token=x9",
    "refresh_token=r1",
  ]);
  assert.deepEqual(missingVariables(draft, vault.env, "main"), []);
  const { url, init } = prepare(draft, vault.env, "main");
  assert.equal(new URL(url).searchParams.get("access_token"), "a+b");
  assert.equal(init.headers.get("Authorization"), "Bearer main");
  assert.equal(init.headers.get("X-Token"), "x9");
  assert.equal(init.body, '{"refresh_token":"r1","push_token":null}');
  const { curl } = prepare(draft, vault.env, "main", true);
  for (const secret of ["main", "x9", "r1", "a%2Bb"])
    assert.ok(!curl.includes(secret));
  // A different token must not replace the saved one.
  const other = parseCurl(
    "curl https://example.org -H 'Authorization: Bearer second'",
    vault,
  );
  assert.equal(other.headers[0].value, "Bearer second");
  assert.equal(savedToken(vault.env), "main");
});

test("bracketed names are registered once and keep existing values", () => {
  const env = registerVariables("id=7", "{{id}}/{{ city }}/{{city}}/{{image_base64}}");
  assert.equal(env, "id=7\ncity=");
  assert.equal(registerVariables(env, "{{city}}"), env);
  // Tokens masked by older versions fall back to the Auth token.
  const draft = newRequest("", "https://example.org/?t={{token}}");
  assert.equal(savedToken("token={{token}}"), "");
  assert.equal(
    prepare(draft, "token={{token}}", "now").url,
    "https://example.org/?t=now",
  );
});

test("variable picker lists distinct names without values, including unset references", () => {
  const draft = newRequest("Test", "{{host}}/items/{{id}}");
  draft.headers = [{ key: "Authorization", value: "Bearer {{token}}" }];
  draft.body = '{"text":"{{ id }}"}';
  assert.deepEqual(
    variableNames("host=https://example.org\ntoken=fixture\nother={{pending}}", [
      draft,
      newRequest("Saved", "{{host}}/{{saved}}"),
    ]),
    ["host", "id", "other", "pending", "saved", "token"],
  );
});
