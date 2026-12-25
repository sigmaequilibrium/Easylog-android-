import assert from "node:assert/strict";
import { test } from "node:test";
import { openApp, trip } from "./app.js";

const vehicles = { easylog_vehicles: ["CAR-1"] };

test("a map opened from the verification queue is on top of it", async () => {
  const storage = { ...vehicles, easylog_trips: [trip({ verificationStatus: "pending" })] };
  await openApp({ storage }, async (page) => {
    await page.getByRole("button", { name: /Review & Commit/ }).click();
    await page.getByTitle("View route map", { exact: true }).click();
    await page.getByRole("heading", { name: "Trip Route Map" }).waitFor();
    const onTop = await page.evaluate(() => {
      const middle = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
      return middle.closest("div.fixed").querySelector("h2").textContent;
    });
    assert.equal(onTop, "Trip Route Map");
  });
});

test("the route map shows both ends of a long trip the first time it is opened", async () => {
  const startLocation = { latitude: -33.8688, longitude: 151.2093, address: "1 George St, Sydney" };
  const endLocation = { latitude: -33.7507, longitude: 150.6944, address: "High St, Penrith" };
  const storage = {
    ...vehicles,
    easylog_trips: [trip({ distance: 55, startLocation, endLocation })],
  };
  await openApp({ storage }, async (page) => {
    await page.getByTitle("View Route Map", { exact: true }).click();
    await page.waitForFunction(() => {
      const map = document.querySelector(".leaflet-container")?.getBoundingClientRect();
      const pins = [...document.querySelectorAll(".leaflet-marker-icon")].filter((pin) => {
        const { x, y, width, height } = pin.getBoundingClientRect();
        const [middle, centre] = [x + width / 2, y + height / 2];
        return middle > map.left && middle < map.right && centre > map.top && centre < map.bottom;
      });
      return pins.length === 2;
    });
  });
});

test("the map only speaks of coordinates that a trip has", async () => {
  // The address of the coordinates is still being looked up.
  const answers = { "reverse-geocode": () => new Promise(() => {}) };
  for (const [place, texts] of [
    [null, ["No location recorded", "No location recorded"]],
    [
      { latitude: -33.8688, longitude: 151.2093 },
      ["Start Coordinates Logged", "Destination Coordinates Logged"],
    ],
  ]) {
    const easylog_trips = [trip({ startLocation: place, endLocation: place })];
    await openApp({ storage: { ...vehicles, easylog_trips }, answers }, async (page) => {
      await page.getByRole("button", { name: "Map View" }).click();
      const shown = page.getByText(/^(No location recorded|\w+ Coordinates Logged)$/);
      await shown.first().waitFor();
      assert.deepEqual(await shown.allInnerTexts(), texts);
    });
  }
});

test("HTML in an address or a name is only text on the map", async () => {
  const html = '<img src="x" onerror="window.ran = true">';
  const place = { latitude: -33.8688, longitude: 151.2093, address: `Address ${html}` };
  const easylog_trips = [trip({ startLocation: place, endLocation: place, clientName: html })];
  await openApp({ storage: { ...vehicles, easylog_trips } }, async (page) => {
    const popup = (title) => page.locator(".leaflet-popup-content").filter({ hasText: title });
    await page.getByTitle("View Route Map", { exact: true }).click();
    for (const [i, title] of ["Trip Start", "Destination"].entries()) {
      await page.locator(".leaflet-marker-icon").nth(i).dispatchEvent("click");
      const text = await popup(title).innerText();
      assert.ok(text.includes(place.address), text);
    }
    await page.getByRole("button", { name: /All Trips/ }).click();
    await page.locator(".leaflet-overlay-pane path").last().dispatchEvent("click");
    await popup(place.address).getByText(html, { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => window.ran), undefined);
  });
});
