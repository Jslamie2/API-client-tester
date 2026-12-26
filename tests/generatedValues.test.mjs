import test from "node:test";
import assert from "node:assert/strict";
import {
  generateLocalValue,
  localGenerator,
  missingVariables,
  newRequest,
  prepare,
} from "../lib/client.ts";

test("client-generated identifiers are independent UUIDs, reusable across requests", () => {
  const id = generateLocalValue("device_id");
  assert.match(
    id,
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
  assert.notEqual(id, generateLocalValue("deviceId"));
  const env = "device_id=" + id;
  const draft = {
    ...newRequest(),
    method: "POST",
    body: '{"device_id":"{{device_id}}"}',
  };
  assert.equal(JSON.parse(prepare(draft, env, "").init.body).device_id, id);
  const form = {
    ...draft,
    mode: "formdata",
    body: JSON.stringify([{ key: "device_id", value: "{{device_id}}" }]),
  };
  assert.equal(prepare(form, env, "").init.body.get("device_id"), id);
});
test("explicit random token is separate from Auth and never generated for issued values", () => {
  for (const key of [
    "token",
    "access_token",
    "job_id",
    "user_id",
    "push_auth",
    "p256dh",
    "expo_token",
    "otp",
    "device_token",
    "idToken",
    "api_key",
  ]) {
    assert.equal(localGenerator(key), undefined);
    assert.throws(() => generateLocalValue(key));
  }
  const d = {
    ...newRequest(),
    method: "POST",
    body: '{"value":"{{random_token}}"}',
  };
  assert.deepEqual(missingVariables(d, "", "auth-fixture"), ["random_token"]);
  const token = generateLocalValue("random_token");
  assert.match(token, /^[0-9a-f]{64}$/);
  assert.equal(
    JSON.parse(prepare(d, "random_token=" + token, "auth-fixture").init.body)
      .value,
    token,
  );
});
