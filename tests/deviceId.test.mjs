import test from "node:test";
import assert from "node:assert/strict";
import {
  rememberDevice,
  withOwnDevice,
  withoutDevice,
} from "../lib/deviceId.ts";

test("each browser keeps its own device_id and shares the rest", (t) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else delete globalThis.localStorage;
  });
  const browser = (entries = {}) => {
    const saved = new Map(Object.entries(entries));
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: (key) => saved.get(key) ?? null,
        setItem: (key, value) => saved.set(key, value),
      },
    });
  };
  assert.equal(withoutDevice("a=1\ndevice_id=x\nb=2"), "a=1\ndevice_id=\nb=2");
  assert.equal(withoutDevice("a=1"), "a=1");
  browser();
  // Another browser's saved ID is not picked up.
  assert.equal(withOwnDevice("device_id=theirs"), "device_id=");
  assert.equal(withOwnDevice("a=1"), "a=1");
  rememberDevice("device_id=", "device_id=mine");
  assert.equal(withOwnDevice("device_id=theirs"), "device_id=mine");
  // Re-adding a deleted name must not erase the ID.
  rememberDevice("a=1", "a=1\ndevice_id=");
  assert.equal(withOwnDevice("device_id="), "device_id=mine");
  rememberDevice("device_id=mine", "device_id=");
  assert.equal(withOwnDevice("device_id="), "device_id=");
  // A browser that subscribed earlier keeps the ID it used.
  browser({ "dw:device-owner": "7", "dw:device_id:7": "before" });
  assert.equal(withOwnDevice("device_id=theirs"), "device_id=before");
});
