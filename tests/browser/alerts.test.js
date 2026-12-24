// The way of an alert from the app through its service worker to the screen that a tap opens.
import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import express from "express";
import { placeAt } from "../drive.js";
import { openApp, port, root, trip } from "./app.js";
import { disconnectCar, tripUnderWay, twoCars } from "./phone.js";

const storage = {
  ...twoCars,
  easylog_trips: [trip({ from: 50000, distance: 10 })],
  "easylog_calibration_CAR-2": { lastCalibrationDate: "2025-12-24T00:00:00.000Z" },
  easylog_active_trip: tripUnderWay(placeAt(0, 0), { registrationNumber: "CAR-2" }),
};

// The browser of the tests shows no alerts. This notes them instead.
const noteAlerts = () => {
  window.alerts = [];
  Object.defineProperty(Notification, "permission", { get: () => "granted" });
  ServiceWorkerRegistration.prototype.showNotification = async (title, { data }) => {
    window.alerts.push({ title, data });
  };
};

const openInstalled = async (t, options, steps) => {
  const app = express().use(express.static(path.join(root, "dist")));
  const server = await new Promise((resolve) => {
    const listening = app.listen(port + 1, "127.0.0.1", () => resolve(listening));
  });
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const url = `http://127.0.0.1:${port + 1}/`;
  await openApp({ ...options, url, serviceWorkers: "allow" }, async (page, { context }) => {
    await page.evaluate(() => navigator.serviceWorker.ready);
    // The driver taps an alert: the service worker gets the event that the browser sends then.
    const tap = async (title) => {
      const alert = await page.waitForFunction(
        (text) => window.alerts.find((shown) => shown.title.startsWith(text)),
        title,
      );
      const [worker] = context.serviceWorkers();
      await worker.evaluate(
        (data) => {
          const notification = { data, close() {} };
          // Only a real tap may bring a window to the front.
          const waitUntil = (work) => work.catch(() => {});
          const event = new Event("notificationclick");
          self.dispatchEvent(Object.assign(event, { notification, waitUntil }));
        },
        await alert.evaluate(({ data }) => data),
      );
    };
    await steps(page, tap);
  });
};

test("a tap on the alert of a saved trip opens the trips that wait", async (t) => {
  await openInstalled(t, { storage, init: noteAlerts }, async (page, tap) => {
    await page.getByRole("button", { name: /End Trip/ }).click();
    await page.getByRole("button", { name: /Save to Logbook/ }).click();
    await tap("Trip saved: needs verification");
    await page.getByRole("heading", { name: /Trip Verification Queue/ }).waitFor();
  });
});

test("a tap on the calibration alert opens the calibration of that car", async (t) => {
  await openInstalled(t, { storage, init: noteAlerts }, async (page, tap) => {
    await disconnectCar(page);
    await tap("⚠️ ATO Odometer Calibration Due");
    await page.getByText("Vehicle To Calibrate").waitFor();
    assert.equal(await page.locator("div.fixed select").first().inputValue(), "CAR-2");
  });
});

test("the links that open the app from an alert lead to the same screens", async () => {
  const url = `http://127.0.0.1:${port}/`;
  await openApp({ storage, url: `${url}?action=verify_trips` }, async (page) => {
    await page.getByRole("heading", { name: /Trip Verification Queue/ }).waitFor();
  });
  await openApp({ storage, url: `${url}?action=calibrate&vehicle=CAR-2` }, async (page) => {
    await page.getByText("Vehicle To Calibrate").waitFor();
    assert.equal(await page.locator("div.fixed select").first().inputValue(), "CAR-2");
  });
});
