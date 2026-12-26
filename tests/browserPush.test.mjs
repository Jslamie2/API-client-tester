import assert from "node:assert/strict";
import test from "node:test";
import { newRequest, prepare, missingVariables } from "../lib/client.ts";
import {
  browserSubscription,
  decodeKey,
  bearerFor,
  deviceFor,
  isSubscriptionRequest,
  pushRequest,
  pushTemplateText,
  savedPushVariables,
  subscribeUrl,
  webApi,
  withPush,
} from "../lib/browserPush.ts";

const d = {
  ...newRequest("Subscribe browser", "{{base_url}}/notifications/subscribe"),
  method: "POST",
};
const publicKey = Buffer.from([4, ...Array(64).fill(251)]).toString(
  "base64url",
);
const data = {
  endpoint: "https://example.org/endpoint",
  expirationTime: null,
  keys: { auth: "fixture-only-auth", p256dh: "fixture-only-key" },
};
const sub = {
  options: { applicationServerKey: decodeKey(publicKey).buffer },
  expirationTime: null,
  toJSON: () => data,
};
test("only subscription POST uses generation and both calls use the same credentials", () => {
  assert.equal(isSubscriptionRequest(d), true);
  assert.equal(isSubscriptionRequest({ ...d, url: subscribeUrl }), true);
  assert.equal(
    isSubscriptionRequest({
      ...d,
      url: "https://example.org/notifications/subscribe",
    }),
    false,
  );
  assert.equal(isSubscriptionRequest({ ...d, method: "GET" }), false);
  assert.equal(
    bearerFor(d, "access_token=explicit", "fallback"),
    "Bearer explicit",
  );
  assert.equal(bearerFor(d, "", "fallback"), "Bearer fallback");
  assert.equal(bearerFor(d, "", ""), "");
});
test("browser keys stay out of the saved template, while Send receives real structured values", () => {
  const env = savedPushVariables(
    "base_url=" + webApi + "\naccess_token=example",
    "test-device",
    publicKey,
  );
  const draft = pushRequest(d, env, "", null);
  assert.equal(draft.url, d.url);
  assert.deepEqual(missingVariables(draft, withPush(env, data), ""), []);
  const request = prepare(draft, withPush(env, data), "");
  assert.equal(request.url, subscribeUrl);
  assert.equal(request.init.headers.get("authorization"), "Bearer example");
  assert.equal(request.init.headers.get("content-type"), "application/json");
  assert.deepEqual(JSON.parse(request.init.body), {
    device_id: "test-device",
    subscription: data,
  });
  const copy = prepare(draft, env, "", true).curl;
  for (const secret of [data.endpoint, data.keys.auth, data.keys.p256dh]) {
    assert(
      ![env, draft.body, copy, pushTemplateText(request.init.body, data)].some(
        (text) => text.includes(secret),
      ),
    );
  }
});
test("PushManager reuses matching keys and avoids replacing expired or incompatible subscriptions", async () => {
  const manager = {
    getSubscription: async () => sub,
    subscribe: async () => assert.fail("unnecessary subscription"),
  };
  assert.deepEqual(await browserSubscription(manager, publicKey), data);
  await assert.rejects(browserSubscription(manager, "AA"), /Reset/);
  await assert.rejects(
    browserSubscription(
      {
        ...manager,
        getSubscription: async () => ({ ...sub, expirationTime: 1 }),
      },
      publicKey,
    ),
    /Reset/,
  );
  assert.deepEqual(
    await browserSubscription(
      {
        getSubscription: async () => null,
        subscribe: async (opts) => {
          assert.equal(opts.userVisibleOnly, true);
          assert.deepEqual(opts.applicationServerKey, decodeKey(publicKey));
          return sub;
        },
      },
      publicKey,
    ),
    data,
  );
});
test("device ID persists separately per subject", (t) => {
  const saved = new Map();
  const prev = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key) => saved.get(key),
      setItem: (key, v) => saved.set(key, v),
    },
  });
  t.after(() => {
    if (prev) Object.defineProperty(globalThis, "localStorage", prev);
    else delete globalThis.localStorage;
  });
  const auth = (sub) =>
    "Bearer test." +
    Buffer.from(JSON.stringify({ sub })).toString("base64url") +
    ".test";
  const first = deviceFor(auth("one"), "");
  const second = deviceFor(auth("two"), "device_id=" + first);
  assert.notEqual(first, second);
  assert.equal(deviceFor(auth("one"), "device_id=" + second), first);
});

test("bearer guidance follows enabled headers and preserves the imported variable in Try it", async () => {
  const { bearerRequirement } = await import("../lib/browserPush.ts");
  const { exampleRequest } = await import("../lib/documentation.ts");
  const login = newRequest("Login", "{{host}}/login");
  assert.equal(bearerRequirement(login), undefined);
  assert.equal(bearerRequirement(d).variable, "access_token");
  const header = { key: "Authorization", value: "Bearer {{access_token}}" };
  assert.equal(
    bearerRequirement({ ...login, headers: [{ ...header, disabled: true }] }),
    undefined,
  );
  const req = exampleRequest({ ...login, headers: [header] });
  assert.equal(bearerRequirement(req).variable, "access_token");
  assert.equal(bearerFor(req, "", ""), "");
  assert.equal(bearerFor(req, "access_token=fixture", ""), "Bearer fixture");
});
