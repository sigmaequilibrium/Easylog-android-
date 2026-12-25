// Stand-ins for the parts of a phone that a live trip needs. The test decides where the phone is,
// when the app is hidden and when the beacon in the car goes off.
import { addFix } from "../../src/services/distance.js";
import { runningTrip } from "./app.js";

/** Runs in the page before the app does, as `init` of openApp. */
export const phone = () => {
  const watchers = new Map();
  let position = JSON.parse(sessionStorage.getItem("position"));
  let watches = 0;
  const geolocation = {
    watchPosition(onPosition) {
      watches += 1;
      const id = watches;
      watchers.set(id, onPosition);
      if (position) setTimeout(() => watchers.get(id)?.(position));
      return id;
    },
    clearWatch: (id) => watchers.delete(id),
    getCurrentPosition(onPosition, onError) {
      if (position) onPosition(position);
      else onError({ code: 2, message: "There is no position." });
    },
  };

  const locks = new Set();
  const wakeLock = {
    request: async () => {
      const lock = new EventTarget();
      lock.release = async () => locks.delete(lock) && lock.dispatchEvent(new Event("release"));
      locks.add(lock);
      return lock;
    },
  };
  let isHidden = false;
  Object.defineProperty(document, "hidden", { get: () => isHidden });
  Object.defineProperty(document, "visibilityState", {
    get: () => (isHidden ? "hidden" : "visible"),
  });

  const alerts = [];
  window.Notification = class {
    static permission = "granted";
    constructor(title, options) {
      alerts.push({ title, body: options.body, tap: () => this.onclick(new Event("click")) });
    }
    close() {}
  };

  const beacon = Object.assign(new EventTarget(), { id: "beacon", name: "Car beacon" });
  beacon.gatt = { connected: true, connect: async () => beacon.gatt };
  const bluetooth = { requestDevice: async () => beacon };

  for (const [name, value] of Object.entries({ geolocation, wakeLock, bluetooth })) {
    Object.defineProperty(navigator, name, { value });
  }
  window.phone = {
    alerts,
    locksHeld: () => locks.size,
    // Another app comes to the front, or this one comes back. Only a visible page keeps the screen on.
    setHidden(value) {
      isHidden = value;
      if (isHidden) locks.forEach((lock) => lock.release());
      document.dispatchEvent(new Event("visibilitychange"));
    },
    moveTo(coords) {
      position = { coords, timestamp: Date.now() };
      sessionStorage.setItem("position", JSON.stringify(position));
      watchers.forEach((onPosition) => onPosition(position));
    },
    turnBeaconOff: () => beacon.dispatchEvent(new Event("gattserverdisconnected")),
  };
};

/** The phone reports one position a second. */
export const follow = async (page, fixes) => {
  for (const fix of fixes) {
    await page.evaluate((coords) => window.phone.moveTo(coords), fix);
    await page.clock.fastForward(1000);
  }
};

/** Titles and texts of the alerts so far. */
export const alerts = (page) =>
  page.evaluate(() => window.phone.alerts.map(({ title, body }) => [title, body]));

/** The car's Bluetooth connects or disconnects, as the Android shell tells the app. */
export const connectCar = (page, name = "Toyota BT", mac = "28:56:5A:11:42:F1") =>
  page.evaluate(([n, m]) => window.EasyLogNative.onBluetoothConnected(n, null, m), [name, mac]);
export const disconnectCar = (page) =>
  page.evaluate(() => window.EasyLogNative.onBluetoothDisconnected());

const device = (vehicleReg, deviceName, deviceMacAddress, defaultTripType = "work") => ({
  vehicleReg,
  deviceName,
  deviceMacAddress,
  defaultTripType,
  autoEndTrip: true,
});

/** Two cars with a Bluetooth device each. Their trips are saved without a review. */
export const twoCars = {
  easylog_vehicles: ["CAR-1", "CAR-2"],
  easylog_bt_config: {
    enabled: true,
    ...device("CAR-1", "Toyota BT", "28:56:5A:11:42:F1"),
    vehicleMappings: [
      device("CAR-1", "Toyota BT", "28:56:5A:11:42:F1"),
      device("CAR-2", "Mazda", "28:56:5A:11:42:F2", "personal"),
    ],
  },
};

/** A trip that is under way since half an hour, and where the car was then. */
export const tripUnderWay = (place, { distance = 12.3, ...changes } = {}) => {
  const trip = runningTrip({ hoursAgo: 0.5, from: 50010, distance, ...changes });
  return addFix(trip, { ...place, accuracy: 5, time: Date.parse(trip.start.timestamp) }, "km");
};
