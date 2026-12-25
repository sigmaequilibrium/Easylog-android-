import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
  notifyCalibrationDue,
  notifyTripEnded,
  notifyTripStarted,
  notifyVerificationNeeded,
  openFromAlert,
} from "../../src/services/notifications.js";
import { trip } from "../trip.js";
import { useStorage } from "./storage.js";

// A browser that allows alerts. Those of the page and those of the service worker are kept apart.
const useBrowser = ({ registration, permission = "granted" } = {}) => {
  const shown = { page: [], worker: [] };
  const opened = [];
  class Notification {
    static permission = permission;
    constructor(title, options) {
      shown.page.push({ title, ...options, tap: () => this.onclick({ preventDefault() {} }) });
    }
    close() {}
  }
  const worker = {
    showNotification: async (title, options) => void shown.worker.push({ title, ...options }),
  };
  const never = new Promise(() => {});
  const ready = registration === "active" ? Promise.resolve(worker) : never;
  const getRegistration = async () => (registration ? worker : undefined);
  const events = { focus() {}, dispatchEvent: ({ type, detail }) => opened.push([type, detail]) };
  const define = (name, value) =>
    Object.defineProperty(globalThis, name, { configurable: true, value });
  define("window", { ...events, Notification });
  define("Notification", Notification);
  define("navigator", { serviceWorker: { ready, getRegistration } });
  return { shown, opened };
};

const saved = trip({ distance: 12.34, verificationStatus: "pending" });
// The number has the sign for decimals that this computer uses.
const driven = (12.3).toLocaleString();

beforeEach(() => useStorage());

test("the alerts of a trip say what was driven", async () => {
  const { shown } = useBrowser({ registration: "active" });
  await notifyTripStarted(saved);
  await notifyTripEnded(saved, "km");
  await notifyVerificationNeeded(saved, "km", 1);
  await notifyVerificationNeeded(saved, "mi", 3);
  assert.deepEqual(shown.page, []);
  assert.deepEqual(
    shown.worker.map(({ title, body, data }) => [title, body, data?.action]),
    [
      ["Trip started: CAR-1", "GPS tracking is on. Drive safely.", undefined],
      [
        `Trip ended: ${driven} km`,
        "CAR-1, 30 min, to 2 Church St, Parramatta.",
        "open_verification",
      ],
      [
        "Trip saved: needs verification",
        `${driven} km (CAR-1). Tap to review Work vs Personal and add a reason.`,
        "open_verification",
      ],
      [
        "Trip saved: needs verification",
        `${driven} mi (CAR-1). Tap to review Work vs Personal and add a reason. 3 trips are waiting.`,
        "open_verification",
      ],
    ],
  );
});

test("the alerts of a trip without a car leave the plate out", async () => {
  const { shown } = useBrowser({ registration: "active" });
  const noCar = { ...saved, registrationNumber: "" };
  await notifyTripStarted(noCar);
  await notifyTripEnded(noCar, "km");
  await notifyVerificationNeeded(noCar, "km", 1);
  const [started, ended, waiting] = shown.worker;
  assert.equal(started.title, "Trip started");
  assert.equal(ended.body, "30 min, to 2 Church St, Parramatta.");
  assert.ok(waiting.body.startsWith(`${driven} km. Tap to review`), waiting.body);
});

test("an alert does not name a destination that nobody knows yet", async () => {
  const { shown } = useBrowser({ registration: "active" });
  const endLocation = { latitude: -33.8, longitude: 151, address: "-33.8000°, 151.0000°" };
  await notifyTripEnded({ ...saved, endLocation }, "km");
  await notifyTripEnded({ ...saved, endLocation: undefined }, "km", { isSaved: false });
  assert.deepEqual(
    shown.worker.map(({ body }) => body),
    ["CAR-1, 30 min.", "CAR-1, 30 min. Open the app to review and save it."],
  );
});

test("an alert that is switched off is not sent", async () => {
  const { shown } = useBrowser({ registration: "active" });
  const send = async (preferences) => {
    useStorage({ easylog_push_preferences: preferences });
    shown.worker.length = 0;
    await notifyTripStarted(saved);
    await notifyTripEnded(saved, "km");
    await notifyVerificationNeeded(saved, "km", 1);
    await notifyCalibrationDue("CAR-1", 40);
    return shown.worker.map(({ tag }) => tag.replace("easylog-", ""));
  };
  assert.deepEqual(await send({}), [
    "trip-started",
    "trip-ended",
    "trip-verification",
    "calibration-car-1",
  ]);
  assert.deepEqual(await send({ notifyTripStarted: false, notifyCalibrationDue: false }), [
    "trip-ended",
    "trip-verification",
  ]);
  assert.deepEqual(await send({ notifyTripEnded: false, notifyAwaitingVerification: false }), [
    "trip-started",
    "calibration-car-1",
  ]);
  assert.deepEqual(await send({ enabled: false }), []);
  const denied = useBrowser({ registration: "active", permission: "denied" });
  assert.equal(await notifyTripStarted(saved), false);
  assert.deepEqual(denied.shown.worker, []);
});

test("without a service worker the page shows the alert, and a tap opens the right screen", async () => {
  const { shown, opened } = useBrowser();
  await notifyVerificationNeeded(saved, "km", 1);
  await notifyCalibrationDue("CAR-1", 40);
  await notifyTripStarted(saved);
  shown.page.forEach(({ tap }) => tap());
  assert.deepEqual(opened, [
    ["open-verification-queue", { tripId: "trip-1" }],
    ["open-calibration-dialog", { vehicleReg: "CAR-1" }],
  ]);
});

test("the page shows the alert when the service worker does not get ready", async (t) => {
  const { shown } = useBrowser({ registration: "installing" });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const sent = notifyTripStarted(saved);
  await new Promise(setImmediate);
  assert.equal(shown.page.length, 0);
  t.mock.timers.tick(3000);
  assert.equal(await sent, true);
  assert.equal(shown.page.length, 1);
});

test("data without a screen only brings the app to the front", () => {
  const { opened } = useBrowser();
  openFromAlert();
  openFromAlert({});
  assert.deepEqual(opened, []);
});
