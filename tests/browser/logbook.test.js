// A saved trip stays as the driver left it, whatever happens to the app.
import assert from "node:assert/strict";
import { test } from "node:test";
import { addTrip, homeNetworkUrl, openApp, stored, trip } from "./app.js";

const oneTrip = { easylog_vehicles: ["CAR-1"], easylog_trips: [trip()] };

test("a new note changes nothing else in the trip", async () => {
  const saved = [
    trip({ id: "a", distance: 12.4 }),
    trip({ id: "b", from: 0, distance: 0.4, isCalibration: true, calibrationDrift: 0 }),
  ].map((t) => ({ ...t, start: { ...t.start, timestamp: "2026-02-10T09:45:30.123+11:00" } }));
  const storage = { easylog_vehicles: ["CAR-1"], easylog_trips: saved };
  await openApp({ storage }, async (page) => {
    for (const [i, before] of saved.entries()) {
      await page.getByTitle("Edit Trip").nth(i).click();
      await page.getByPlaceholder(/Client Meeting with XYZ/).fill("Roof repair");
      await page.getByRole("button", { name: /Save Trip/ }).click();
      await page.getByText("Roof repair").nth(i).waitFor();
      const after = (await stored(page, "easylog_trips")).find(({ id }) => id === before.id);
      assert.deepEqual(after, { ...JSON.parse(JSON.stringify(before)), notes: "Roof repair" });
    }
  });
});

test("the first calibration of a car adds no distance", async () => {
  const work = trip({ registrationNumber: "VAN-2", distance: 100 });
  const storage = { easylog_vehicles: ["CAR-1", "VAN-2"], easylog_trips: [work] };
  await openApp({ storage }, async (page) => {
    await page.getByTitle(/Odometer Calibration/).click();
    await page.getByPlaceholder("0", { exact: true }).fill("85000");
    await page.getByRole("button", { name: /Confirm Calibration/ }).click();
    await page.getByText(/Odometer calibrated for CAR-1/).waitFor();
    const [first] = await stored(page, "easylog_trips");
    assert.deepEqual([first.start.value, first.end.value, first.distance], [85000, 85000, 0]);
    // Business use is still all that was driven.
    await page.getByText("100%", { exact: true }).waitFor();
  });
});

test("a phone that opens the app over http can save trips too", async () => {
  await openApp({ storage: oneTrip, url: homeNetworkUrl }, async (page) => {
    assert.equal(await page.evaluate(() => isSecureContext), false);
    await page.getByTitle("Edit Trip").click();
    await page.getByPlaceholder(/Client Meeting with XYZ/).fill("Roof repair");
    await page.getByRole("button", { name: /Save Trip/ }).click();
    await page.getByRole("main").getByText("Roof repair").waitFor();
    await addTrip(page, { from: 20000, to: 20040 });
    const [added, edited] = await stored(page, "easylog_trips");
    assert.deepEqual([added.end.value, edited.notes], [20040, "Roof repair"]);
    assert.notEqual(added.id, edited.id);
  });
});
