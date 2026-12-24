// Runs public/notification-click.js as the service worker does, with stand-ins for its windows.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const script = readFileSync(new URL("../../public/notification-click.js", import.meta.url), "utf8");

// Taps an alert with this data and tells what happened.
const tap = async (data, { windows = [] } = {}) => {
  const events = [];
  let onClick;
  let done;
  const self = {
    addEventListener: (type, listener) => (onClick = type === "notificationclick" && listener),
    clients: {
      matchAll: async (options) => {
        assert.deepEqual({ ...options }, { type: "window", includeUncontrolled: true });
        return windows.map((name) => ({
          postMessage: (message) => events.push([name, JSON.parse(JSON.stringify(message))]),
          focus: async () => events.push([name, "focus"]),
        }));
      },
      openWindow: async (link) => events.push(["open", link]),
    },
  };
  vm.runInNewContext(script, { self });
  onClick({
    notification: { data, close: () => events.push("closed") },
    waitUntil: (promise) => (done = promise),
  });
  await done;
  return events;
};

test("a tapped alert brings the open app to the front and says what to show", async () => {
  const data = { action: "open_verification", tripId: "trip-1" };
  assert.deepEqual(await tap(data, { windows: ["newest", "older"] }), [
    "closed",
    ["newest", { type: "alert-tapped", data }],
    ["newest", "focus"],
  ]);
});

test("without an open app, a tapped alert opens it with the link for its screen", async () => {
  const opened = async (data) => (await tap(data)).at(-1);
  assert.deepEqual(await opened({ action: "open_verification" }), [
    "open",
    "/?action=verify_trips",
  ]);
  assert.deepEqual(await opened({ action: "open_calibration", vehicleReg: "A 1" }), [
    "open",
    "/?action=calibrate&vehicle=A%201",
  ]);
  assert.deepEqual(await opened({ action: "open_calibration" }), [
    "open",
    "/?action=calibrate&vehicle=",
  ]);
  assert.deepEqual(await opened(null), ["open", "/"]);
});
