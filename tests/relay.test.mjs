import test from "node:test";
import assert from "node:assert/strict";
import { isPrivateHost, sendRequest, RelayError } from "../lib/relay.ts";
import { relay } from "../server/relay.ts";

const site = "https://tester.example.com";
// Runs the browser half against the server half without a network.
async function roundTrip(url, init, upstream) {
  const original = globalThis.fetch;
  globalThis.fetch = (path, options) =>
    relay(new Request(site + path, options), upstream);
  try {
    return await sendRequest(url, { headers: new Headers(), ...init }, site);
  } finally {
    globalThis.fetch = original;
  }
}

test("relay forwards method, headers and body, and returns the real status", async () => {
  let seen;
  const res = await roundTrip(
    "https://api.example.org/orders?q=a%20b",
    {
      method: "POST",
      headers: new Headers({
        Authorization: "Bearer fixture",
        "Content-Type": "application/json",
        "Content-Length": "999",
      }),
      body: '{"name":"é"}',
    },
    async (url, options) => {
      seen = { url, options };
      return Response.json({ error: "no" }, {
        status: 401,
        headers: { "Set-Cookie": "dw_session=evil" },
      });
    },
  );
  assert.equal(seen.url, "https://api.example.org/orders?q=a%20b");
  assert.equal(seen.options.method, "POST");
  assert.equal(seen.options.redirect, "manual");
  assert.equal(seen.options.headers.get("authorization"), "Bearer fixture");
  assert.equal(seen.options.headers.has("content-length"), false);
  assert.equal(new TextDecoder().decode(seen.options.body), '{"name":"é"}');
  // A 401 from the API is a result, not an ended session.
  assert.equal(res.status, 401);
  assert.equal(res.headers.has("set-cookie"), false);
  assert.deepEqual(await res.json(), { error: "no" });
});

test("relay keeps uploaded files and their form boundary", async () => {
  const form = new FormData();
  form.append("device_id", "d1");
  form.append("image", new File(["pixels"], "shot.png", { type: "image/png" }));
  let received;
  await roundTrip(
    "https://api.example.org/upload",
    { method: "POST", body: form },
    async (url, options) => {
      received = await new Request(url, options).formData();
      return new Response(null, { status: 204 });
    },
  );
  assert.equal(received.get("device_id"), "d1");
  assert.equal(received.get("image").name, "shot.png");
  assert.equal(await received.get("image").text(), "pixels");
});

test("relay shows redirects, hides HTML types and refuses private addresses", async () => {
  const moved = await roundTrip(
    "https://api.example.org/old",
    { method: "GET" },
    async () =>
      new Response(null, { status: 302, headers: { Location: "/new" } }),
  );
  assert.equal(moved.status, 302);
  assert.equal(await moved.text(), "Redirects to https://api.example.org/new");
  await assert.rejects(
    roundTrip("https://down.example.org/", { method: "GET" }, async () => {
      throw Error();
    }),
    RelayError,
  );
  const ask = (url, method = "GET") =>
    relay(
      new Request(site + "/api/relay", {
        method: "POST",
        headers: {
          "X-Relay-Url": url,
          "X-Relay-Method": method,
          "X-Relay-Headers": "[]",
        },
      }),
      async () =>
        new Response("<script>", { headers: { "Content-Type": "text/html" } }),
    );
  const page = await ask("https://example.org/");
  assert.match(page.headers.get("content-type"), /^text\/plain/);
  assert.equal(page.headers.get("x-content-type-options"), "nosniff");
  for (const url of [
    "http://localhost:3000/",
    "http://127.1/",
    "http://2130706433/",
    "http://169.254.169.254/latest",
    "http://10.0.0.1/",
    "http://[::1]/",
    "http://[::ffff:127.0.0.1]/",
    "http://[fd00::1]/",
    "file:///etc/passwd",
    "nonsense",
  ])
    assert.equal((await ask(url)).status, 400, url);
  assert.equal((await ask("https://example.org/", "TRACE")).status, 400);
  for (const host of ["agentic-backend.fly.dev", "8.8.8.8", "172.32.0.1"])
    assert.equal(isPrivateHost(host), false, host);
});
