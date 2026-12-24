import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { openApp, root, trip } from "./app.js";

// Every address in the code that data can go to, and its name in the text about privacy.
const services = {
  "nominatim.openstreetmap.org": "OpenStreetMap",
  "{s}.tile.openstreetmap.org": "OpenStreetMap",
  "server.arcgisonline.com": "Esri",
  "{s}.basemaps.cartocdn.com": "CARTO",
  "api.bigdatacloud.net": "BigDataCloud",
  "ipapi.co": "ipapi.co",
  "generativelanguage.googleapis.com": "Google Gemini",
  "fonts.googleapis.com": "Google Fonts",
};
// Addresses that are only names or examples. Nothing is sent to them.
const notContacted = ["localhost", "www.w3.org", "schemas.android.com", "easylog.app"];

const addressesInTheCode = () => {
  const files = readdirSync(path.join(root, "src"), { recursive: true })
    .filter((file) => /\.jsx?$/.test(file))
    .map((file) => path.join("src", file));
  const found = new Set();
  for (const file of [...files, "server.js", "index.html"]) {
    const text = readFileSync(path.join(root, file), "utf8");
    for (const [, host] of text.matchAll(/https?:\/\/([\w.{}-]+)/g)) found.add(host);
  }
  return [...found].filter((host) => !notContacted.includes(host));
};

const storage = { easylog_vehicles: ["CAR-1"], easylog_trips: [trip()] };

test("the text about privacy names every service that gets data", async () => {
  await openApp({ storage }, async (page) => {
    await page.getByRole("button", { name: /v2\.0\.0/ }).click();
    const text = await page.getByText("What Leaves Your Device").locator("..").innerText();
    for (const host of addressesInTheCode()) {
      assert.ok(services[host], `the privacy text has to say what ${host} gets`);
      assert.ok(text.includes(services[host]), `${services[host]} is missing in the privacy text`);
    }
    for (const sent of [
      "position",
      "Addresses you search for",
      "photos",
      "client names",
      "notes",
    ]) {
      assert.ok(text.includes(sent), `"${sent}" is missing in the privacy text`);
    }
  });
});

test("the app does not say that everything stays on the device", async () => {
  await openApp({ storage }, async (page) => {
    const claim = /100% on-device|exclusively on your device|privacy-first/i;
    assert.doesNotMatch(await page.locator("body").innerText(), claim);
    await page.getByRole("button", { name: /v2\.0\.0/ }).click();
    await page.getByRole("button", { name: /Check for Updates Now/ }).waitFor();
    assert.doesNotMatch(await page.locator("body").innerText(), claim);
  });
});
