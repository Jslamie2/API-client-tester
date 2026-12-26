import {
  environmentValues,
  prepare,
  setEnvironmentValue,
  type Draft,
} from "./client.ts";

export const webApi = "https://agentic-backend.fly.dev/web/v1";
export const subscribeUrl = webApi + "/notifications/subscribe";
export const pushNames = ["push_endpoint", "push_p256dh", "push_auth"] as const;
export type SubscriptionData = {
  endpoint: string;
  expirationTime: number | null;
  keys: { p256dh: string; auth: string };
};
export class PushError extends Error {}
export function isSubscriptionRequest(d: Draft) {
  if (d.method !== "POST") return false;
  const path = d.url.trim().split(/[?#]/)[0].replace(/\/$/, "");
  return (
    path === subscribeUrl ||
    /^(\{\{[^{}]+\}\}(?:\/web\/v1)?|\/web\/v1)\/notifications\/subscribe$/.test(
      path,
    )
  );
}
export function pushSupported() {
  return (
    window.isSecureContext &&
    "serviceWorker" in navigator &&
    "Notification" in window &&
    "PushManager" in window
  );
}
// Only flag requests that declare a bearer header or use the Web API push helper.
export function bearerRequirement(d: Draft, push = isSubscriptionRequest(d)) {
  const header = d.headers.find(
    (h) => !h.disabled && /^authorization$/i.test(h.key.trim()),
  );
  if (!header) return push ? { variable: "access_token" } : undefined;
  const value = header.value.trim();
  if (!push && !/^bearer(?:\s|$)/i.test(value)) return undefined;
  const variable = value.match(/^bearer\s+\{\{\s*([^{}\n]+?)\s*\}\}$/i)?.[1];
  return { variable };
}
export function bearerFor(d: Draft, env: string, token: string) {
  const authHeader = d.headers.find(
    (h) => !h.disabled && /^authorization$/i.test(h.key.trim()),
  );
  try {
    const req = prepare(
      {
        ...d,
        headers: [
          authHeader ?? {
            key: "Authorization",
            value: "Bearer {{access_token}}",
          },
        ],
        method: "GET",
        url: subscribeUrl,
        params: undefined,
      },
      env,
      token,
    );
    const auth = req.init.headers.get("authorization");
    if (auth && /^Bearer [^\s{}<>]+$/i.test(auth)) return auth;
  } catch {}
  return "";
}
export function decodeKey(value: string) {
  const encoded = value.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(
    atob(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, "=")),
    (c) => c.charCodeAt(0),
  );
}
export function matchesKey(subscription: PushSubscription, publicKey: string) {
  try {
    const key = subscription.options.applicationServerKey;
    if (
      !key ||
      !publicKey ||
      (subscription.expirationTime != null &&
        subscription.expirationTime <= Date.now())
    )
      return false;
    const actual = new Uint8Array(key),
      expected = decodeKey(publicKey);
    return (
      actual.length === expected.length &&
      expected.every((v, i) => actual[i] === v)
    );
  } catch {
    return false;
  }
}
export function readSubscription(sub: PushSubscription): SubscriptionData {
  const { endpoint, keys } = sub.toJSON();
  if (!endpoint || !keys?.p256dh || !keys.auth)
    throw new PushError(
      "The browser did not return a complete subscription. Check push settings and retry.",
    );
  return {
    endpoint,
    expirationTime: sub.expirationTime ?? null,
    keys: { p256dh: keys.p256dh, auth: keys.auth },
  };
}
export function subscriptionTemplate(expirationTime: number | null = null) {
  return JSON.stringify(
    {
      device_id: "{{device_id}}",
      subscription: {
        endpoint: "{{push_endpoint}}",
        expirationTime,
        keys: { p256dh: "{{push_p256dh}}", auth: "{{push_auth}}" },
      },
    },
    null,
    2,
  );
}
export function pushValues(data: SubscriptionData) {
  return {
    push_endpoint: data.endpoint,
    push_p256dh: data.keys.p256dh,
    push_auth: data.keys.auth,
  };
}
export function withPush(env: string, data: SubscriptionData) {
  for (const [key, value] of Object.entries(pushValues(data)))
    env = setEnvironmentValue(env, key, value);
  return env;
}
export function pushTemplateText(text: string, data: SubscriptionData) {
  for (const [key, value] of Object.entries(pushValues(data)))
    text = text.replaceAll(value, "{{" + key + "}}");
  return text;
}
export function pushRequest(
  d: Draft,
  env: string,
  token: string,
  expiration: number | null,
) {
  let keepUrl = false;
  try {
    keepUrl = prepare({ ...d, method: "GET" }, env, token).url === subscribeUrl;
  } catch {}
  const headers = d.headers.filter(
    (h) => !/^content-type$/i.test(h.key.trim()),
  );
  headers.push({ key: "Content-Type", value: "application/json" });
  if (
    !headers.some((h) => !h.disabled && /^authorization$/i.test(h.key.trim()))
  )
    headers.push({ key: "Authorization", value: "Bearer {{access_token}}" });
  return {
    ...d,
    headers,
    url: keepUrl ? d.url : subscribeUrl,
    params: undefined,
    mode: "raw" as const,
    body: subscriptionTemplate(expiration),
  };
}
export function savedPushVariables(env: string, id: string, publicKey: string) {
  for (const key of pushNames) env = setEnvironmentValue(env, key, "");
  return setEnvironmentValue(
    setEnvironmentValue(env, "device_id", id),
    "vapid_public_key",
    publicKey,
  );
}
export function deviceFor(authorization: string, env: string) {
  // A subject is only a local storage namespace. The API verifies the token.
  let user = "browser";
  try {
    const claims = JSON.parse(
      new TextDecoder().decode(decodeKey(authorization.split(".")[1])),
    );
    const id = claims.sub ?? claims.user_id ?? claims.id;
    if (typeof id === "string" || typeof id === "number") user = String(id);
  } catch {}
  const key = "dw:device_id:" + user;
  const previous = localStorage.getItem(key);
  const existing = environmentValues(env).get("device_id");
  const owner = localStorage.getItem("dw:device-owner");
  const id =
    previous ||
    ((!owner || owner === user) &&
    existing &&
    /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(existing)
      ? existing
      : crypto.randomUUID());
  localStorage.setItem(key, id);
  localStorage.setItem("dw:device-owner", user);
  return id;
}
export async function getPublicKey(authorization: string) {
  const res = await fetch(webApi + "/notifications/vapid-public-key", {
    headers: { Authorization: authorization },
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok)
    throw new PushError(
      "VAPID key request failed (HTTP " +
        res.status +
        "). Check the Web API token.",
    );
  const key = (await res.json())?.public_key;
  try {
    const bytes = decodeKey(key);
    if (bytes.length === 65 && bytes[0] === 4) return key as string;
  } catch {}
  throw new PushError("The Web API did not return a valid VAPID public key.");
}
export async function browserSubscription(
  manager: PushManager,
  publicKey: string,
) {
  const current = await manager.getSubscription();
  if (current) {
    if (!matchesKey(current, publicKey))
      throw new PushError(
        "The existing subscription has expired or uses another VAPID key. Reset it before generating a new one.",
      );
    return readSubscription(current);
  }
  return readSubscription(
    await manager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: decodeKey(publicKey),
    }),
  );
}
export async function removeRegistration(auth: string, id: string) {
  const res = await fetch(webApi + "/notifications/unsubscribe", {
    method: "DELETE",
    headers: { Authorization: auth, "Content-Type": "application/json" },
    body: JSON.stringify({ device_id: id }),
    redirect: "error",
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok)
    throw new PushError(
      "Backend removal failed (HTTP " +
        res.status +
        "). The browser subscription was kept.",
    );
}
