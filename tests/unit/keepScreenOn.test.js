import assert from "node:assert/strict";
import { test } from "node:test";
import { keepScreenOn } from "../../src/services/deviceFeedback.js";

// A page with a screen that the browser lets go off when the page is hidden.
const usePage = () => {
  const page = Object.assign(new EventTarget(), { visibilityState: "visible" });
  const locks = new Set();
  const requests = [];
  const request = async () => {
    const lock = new EventTarget();
    lock.release = async () => {
      if (locks.delete(lock)) lock.dispatchEvent(new Event("release"));
    };
    requests.push(lock);
    await new Promise(setImmediate);
    locks.add(lock);
    return lock;
  };
  const define = (name, value) =>
    Object.defineProperty(globalThis, name, { configurable: true, value });
  define("document", page);
  define("navigator", { wakeLock: { request } });
  const show = async (visibilityState) => {
    page.visibilityState = visibilityState;
    if (visibilityState === "hidden") for (const lock of locks) await lock.release();
    page.dispatchEvent(new Event("visibilitychange"));
    await settle();
  };
  return { locks, requests, show };
};
const settle = async () => {
  for (let i = 0; i < 3; i++) await new Promise(setImmediate);
};

test("the screen is kept on again each time the app comes back", async () => {
  const { locks, requests, show } = usePage();
  const told = [];
  const stop = keepScreenOn((isOn) => told.push(isOn));
  await settle();
  assert.deepEqual([locks.size, told], [1, [true]]);
  await show("hidden");
  assert.deepEqual([locks.size, told], [0, [true, false]]);
  await show("visible");
  await show("visible");
  assert.deepEqual([locks.size, requests.length, told], [1, 2, [true, false, true]]);
  stop();
  await settle();
  assert.deepEqual([locks.size, told.at(-1)], [0, false]);
  await show("visible");
  assert.equal(requests.length, 2, "asked again after the trip");
});

test("a lock that comes after the end is given back", async () => {
  const { locks, requests } = usePage();
  const told = [];
  keepScreenOn((isOn) => told.push(isOn))();
  await settle();
  assert.deepEqual([requests.length, locks.size, told], [1, 0, [false]]);
});

test("a browser that cannot keep the screen on is left alone", () => {
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: {} });
  assert.doesNotThrow(() => keepScreenOn(() => assert.fail("nothing to tell"))());
});
