// Shared by the browser tests. Starts the built app on its real server, opens it in Chromium
// and keeps every request on this computer.
//
// TEST_PORT picks another port, the one after it is used too. APP_URL tests an app that is
// already running.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { after, before } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

export const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const port = Number(process.env.TEST_PORT) || 3210;
const appUrl = process.env.APP_URL || `http://127.0.0.1:${port}/`;

// The day every test takes place on, in the middle of a financial year.
export const now = new Date("2026-02-10T10:00:00+11:00");

let server;
let browser;

const startServer = () =>
  new Promise((resolve, reject) => {
    server = spawn(process.execPath, ["server.js", "--production"], {
      cwd: root,
      // Without a key the server never asks Gemini, whatever is in .env.
      env: { ...process.env, PORT: String(port), BIND_ADDRESS: "127.0.0.1", GEMINI_API_KEY: "" },
      stdio: ["ignore", "pipe", "inherit"],
    });
    server.stdout.on("data", (text) => String(text).includes("running on") && resolve());
    server.on("error", reject);
    server.on("exit", (code) => reject(new Error(`The server stopped early (code ${code}).`)));
  });

before(async () => {
  if (!process.env.APP_URL) await startServer();
  browser = await chromium.launch({
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      "--no-proxy-server",
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
    ],
  });
});

after(async () => {
  await browser?.close();
  server?.removeAllListeners("exit");
  server?.kill();
});

// What the server answers in a test. No answer means that the service is not available.
const defaultAnswers = {
  "reverse-geocode": () => ({ address: "5 Test Street, Sydney" }),
  geocode: () => ({ results: [] }),
  "predict-trip-tag": () => null,
  "analyze-odometer": () => ({ mileage: 0 }),
};

/**
 * Opens the app in a window of its own, runs the steps and closes it again. An error on the
 * page fails the test.
 *
 * storage         what is stored on the device, by localStorage key
 * answers         server answers by endpoint name: (request) => data, or null for a failure
 * init            a function that runs in the page before the app does
 * serviceWorkers  "allow" for the installed app. Its requests are not intercepted, because
 *                 Chromium keeps reinstalling a service worker whose requests are answered here.
 *                 The test has to serve the app itself then.
 * url             where the test serves the app itself
 *
 * The steps get the page, and { context, outside }: outside lists requests to other hosts.
 */
export const openApp = async (options, steps) => {
  const {
    width = 390,
    height = 844,
    touch = width < 1000,
    storage = {},
    answers = {},
    init,
    serviceWorkers = "block",
    url = appUrl,
  } = options;
  assert.ok(serviceWorkers === "block" || options.url, "serve the app in the test itself");
  const context = await browser.newContext({
    viewport: { width, height },
    isMobile: touch,
    hasTouch: touch,
    locale: "en-AU",
    timezoneId: "Australia/Sydney",
    geolocation: { latitude: -33.8688, longitude: 151.2093, accuracy: 5 },
    permissions: ["geolocation", "camera"],
    serviceWorkers,
    storageState: {
      cookies: [],
      origins: [
        {
          origin: new URL(url).origin,
          localStorage: Object.entries(storage).map(([name, value]) => ({
            name,
            value: typeof value === "string" ? value : JSON.stringify(value),
          })),
        },
      ],
    },
  });
  context.setDefaultTimeout(15000);
  const outside = [];
  const errors = [];
  if (serviceWorkers === "block") {
    const allAnswers = { ...defaultAnswers, ...answers };
    await context.route("**/*", async (route) => {
      const request = route.request();
      const { origin, pathname } = new URL(request.url());
      if (origin !== new URL(url).origin) {
        outside.push(request.url());
        return route.abort();
      }
      if (!pathname.startsWith("/api/")) return route.continue();
      const answer = await allAnswers[pathname.slice("/api/".length)]?.(request);
      return answer ? route.fulfill({ json: answer }) : route.fulfill({ status: 503, json: {} });
    });
  }
  try {
    await context.clock.install({ time: now });
    if (init) await context.addInitScript(init);
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(url);
    await page.getByTitle("Settings").waitFor();
    await steps(page, { context, outside });
    assert.deepEqual(errors, [], "errors on the page");
  } finally {
    await context.unrouteAll({ behavior: "ignoreErrors" });
    await context.close();
  }
};

// What the app has stored on the device under this key.
export const stored = (page, key) =>
  page.evaluate((name) => {
    const text = localStorage.getItem(name);
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }, key);

// A finished trip as the app stores it. The changes are laid over it.
export const trip = ({
  id = "trip-1",
  hoursAgo = 2,
  from = 10000,
  distance = 20,
  startLocation = { latitude: -33.8688, longitude: 151.2093, address: "1 George St, Sydney" },
  endLocation = { latitude: -33.815, longitude: 151.0011, address: "2 Church St, Parramatta" },
  ...changes
} = {}) => {
  const started = now.getTime() - hoursAgo * 3600000;
  return {
    id,
    status: "completed",
    verificationStatus: "verified",
    start: { value: from, timestamp: new Date(started).toISOString(), location: startLocation },
    end: {
      value: from + Math.round(distance),
      timestamp: new Date(started + 1800000).toISOString(),
      location: endLocation,
    },
    distance,
    notes: "",
    clientName: "",
    tripType: "work",
    registrationNumber: "CAR-1",
    trackingMode: "gps",
    startLocation,
    endLocation,
    ...changes,
  };
};
