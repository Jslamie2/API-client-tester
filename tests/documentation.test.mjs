import test from "node:test";
import assert from "node:assert/strict";
import { newRequest, parseExport, prepare } from "../lib/client.ts";
import {
  exampleRequest,
  guideFor,
  inCollection,
  inputs,
} from "../lib/documentation.ts";

test("collection guides include nested folders and isolate similarly named collections", () => {
  const {
    requests: [request],
  } = parseExport({
    info: { name: "Demo" },
    item: [
      {
        name: "Users",
        item: [
          {
            name: "Read profile",
            request: {
              method: "GET",
              description: { content: "Read your profile" },
              url: "{{host}}/users/:userId",
            },
          },
        ],
      },
    ],
  });
  assert(inCollection(request, "Demo"));
  assert(!inCollection(request, "Demo API"));
  assert.equal(guideFor(request).summary, "Read your profile");
  assert.equal(
    guideFor({ ...request, documentation: { summary: "New overview" } })
      .summary,
    "New overview",
  );
  assert.equal(exampleRequest(request).url, "{{host}}/users/{{userId}}");
});
test("test copies replace literals and preserve JSON types, with no edits to the original", () => {
  const request = {
    ...newRequest(
      "Login",
      "{{host}}/login?email=private",
      "Dash Wisely Auth / user",
    ),
    method: "POST",
    headers: [{ key: "Authorization", value: "Bearer private" }],
    body: '{"password":"private","count":{{n}},"user":{"name":"private"}}',
  };
  const saved = structuredClone(request);
  const sample = exampleRequest(request);
  assert(!JSON.stringify(sample).includes("private"));
  assert.equal(sample.headers[0].value, "Bearer {{token}}");
  assert(inputs(sample).some((x) => x.name === "user.name"));
  assert.equal(JSON.parse(prepare(sample, "n=3", "").init.body).count, 3);
  assert.deepEqual(request, saved);
  assert.match(guideFor(request).verify, /Me/);
});
test("multipart documentation retains repeated file rows and coordinates", () => {
  const request = {
    ...newRequest(
      "Submit simultaneous offers",
      "{{base_url}}/route/add_simultaneous_route",
      "DashWisely Web API v1 / Upload",
    ),
    method: "POST",
    mode: "formdata",
    body: JSON.stringify([
      { key: "coordinates", value: "private" },
      ...Array(2).fill({ key: "images", type: "file", value: "private" }),
    ]),
  };
  const sample = exampleRequest(request);
  assert.equal(inputs(sample).filter((x) => x.kind === "File").length, 2);
  assert(!sample.body.includes("private"));
  assert.match(guideFor(request).setup, /two screenshots/);
  assert.match(guideFor(request).responses, /413/);
});
