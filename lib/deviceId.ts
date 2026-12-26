import { environmentValues, setEnvironmentValue } from "./client.ts";

// Push notifications go to one browser per device_id, so its value stays in
// this browser. Everything else in the workspace is shared.
const name = "device_id";
const storageKey = "dw-device-id";

const valueIn = (env: string) => environmentValues(env).get(name);

function remembered() {
  try {
    const own = localStorage.getItem(storageKey);
    if (own !== null) return own;
    // The ID this browser subscribed with before IDs were kept separate.
    const owner = localStorage.getItem("dw:device-owner");
    return (owner && localStorage.getItem("dw:device_id:" + owner)) || "";
  } catch {
    return "";
  }
}

export function rememberDevice(before: string, after: string) {
  const id = valueIn(after);
  // A name that was only just added has no value to remember.
  if (id === undefined || id === (valueIn(before) ?? "")) return;
  try {
    localStorage.setItem(storageKey, id);
  } catch {}
}

export function withOwnDevice(env: string) {
  return valueIn(env) === undefined
    ? env
    : setEnvironmentValue(env, name, remembered());
}

export function withoutDevice(env: string) {
  return valueIn(env) === undefined ? env : setEnvironmentValue(env, name, "");
}
