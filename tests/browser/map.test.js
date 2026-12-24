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
