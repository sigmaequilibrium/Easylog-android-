// Trips that the driver starts and ends by hand, and that GPS measures.
import assert from "node:assert/strict";
import { test } from "node:test";
import { drive, placeAt, positions, repeat } from "../drive.js";
import { openApp, stored, trip } from "./app.js";
import { alerts, follow, phone, tripUnderWay } from "./phone.js";

const oneTrip = {
  easylog_vehicles: ["CAR-1"],
  easylog_trips: [trip({ from: 50000, distance: 10 })],
};
const exact = { accuracy: 5, speed: 10 };
const activeTrip = (page) => stored(page, "easylog_active_trip");

const openStartDialog = (page) => page.getByRole("button", { name: /Start GPS Trip/ }).click();
const start = (page) => page.getByRole("button", { name: /Start Live GPS Tracking/ }).click();
const end = (page) => page.getByRole("button", { name: /End Trip & Save Logbook/ }).click();
const save = (page) => page.getByRole("button", { name: /Save to Logbook/ }).click();
const summary = (page) => page.getByRole("heading", { name: "Trip Completed" });

test("a drive is right within 2 percent, whatever happens to the app on the way", async () => {
  const seconds = drive([
    ...repeat(2, { metres: 700, kmh: 50 }, { wait: 20 }),
    { metres: 900, kmh: 70 },
    { wait: 5 },
  ]);
  const fixes = positions(seconds, { drift: 3, jitter: 1, accuracy: 8 });
  const [first, second, third] = [0, 1, 2].map((i) =>
    fixes.slice((i * fixes.length) / 3, ((i + 1) * fixes.length) / 3),
  );
  await openApp({ storage: oneTrip, init: phone }, async (page) => {
    await follow(page, first.slice(0, 1));
    await openStartDialog(page);
    await start(page);
    await follow(page, first);
    await page.reload();
    await follow(page, second);
    await page.getByTitle("Settings").click();
    await page.getByRole("button", { name: "2. Auto" }).click();
    await page.getByLabel(/Keep Screen Awake While Driving/).click();
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await follow(page, third);
    await end(page);
    await save(page);
    const [saved] = await stored(page, "easylog_trips");
    const driven = seconds.at(-1).driven / 1000;
    assert.ok(Math.abs(saved.distance / driven - 1) < 0.02 + 0.05 / driven, `${saved.distance}`);
    assert.deepEqual([saved.start.value, saved.end.value], [50010, 50012]);
    assert.deepEqual(
      ["lastFix", "driven", "stop", "tripTypeChosen"].filter((name) => name in saved),
      [],
    );
  });
});

test("a car that stands still does not drive", async () => {
  await openApp({ storage: oneTrip, init: phone }, async (page) => {
    const parked = positions(drive([{ wait: 240 }]), { drift: 12, jitter: 3, accuracy: 25 });
    await follow(page, parked.slice(0, 1));
    await openStartDialog(page);
    await start(page);
    await follow(page, parked);
    assert.equal((await activeTrip(page)).distance, 0);
    await page.getByText(/stopped/i).waitFor();
  });
});

test("a trip does not start at a rough position", async () => {
  const lookUp = (request) => ({
    address: `Street at ${new URL(request.url()).searchParams.get("lat")}`,
  });
  const answers = { "reverse-geocode": lookUp };
  await openApp({ storage: oneTrip, answers, init: phone }, async (page) => {
    await follow(page, [{ ...placeAt(-90000, 0), accuracy: 2500, speed: null }]);
    await openStartDialog(page);
    await page.getByText("Your position is only known to ±2500 m.").waitFor();
    await start(page);
    const { latitude, longitude } = placeAt(0, 0);
    await follow(page, [
      { latitude, longitude, ...exact },
      { ...placeAt(500, 0), ...exact },
      { ...placeAt(1000, 0), ...exact },
    ]);
    await page.waitForFunction(
      (text) => localStorage.getItem("easylog_active_trip").includes(text),
      `Street at ${latitude}`,
    );
    const { distance, startLocation } = await activeTrip(page);
    assert.ok(Math.abs(distance - 1) < 0.001, `${distance} km`);
    assert.deepEqual([startLocation.latitude, startLocation.longitude], [latitude, longitude]);
  });
});

test("the summary opens at once and shows no old address, however slow the services are", async () => {
  const [from, to] = [placeAt(0, 0), placeAt(12000, 0)];
  const lookUps = [];
  const answers = {
    "reverse-geocode": () => new Promise((resolve) => lookUps.push(resolve)),
  };
  const storage = { ...oneTrip, easylog_active_trip: tripUnderWay(from) };
  await openApp({ storage, answers, init: phone }, async (page) => {
    await follow(page, [{ ...to, ...exact }]);
    await end(page);
    await summary(page).waitFor({ timeout: 3000 });
    const place = `${to.latitude.toFixed(4)}°, ${to.longitude.toFixed(4)}°`;
    await page.getByText(place).waitFor();
    await save(page);
    await page.getByRole("button", { name: "Done", exact: true }).click();
    const [saved] = await stored(page, "easylog_trips");
    assert.deepEqual(
      [saved.endLocation.latitude, saved.endLocation.address],
      [to.latitude, place],
      "the end is not where the car stopped",
    );
    // The address comes when a service answers.
    lookUps.forEach((answer) => answer({ address: "7 Test Street, Hornsby" }));
    await page.getByRole("main").getByText("7 Test Street, Hornsby").waitFor();
    // The next trip starts without the summary of the last one.
    await openStartDialog(page);
    await start(page);
    await page.getByText("Distance Travelled").waitFor();
    assert.equal(await summary(page).count(), 0);
  });
});

test("a trip that has ended keeps its end while the driver reviews it", async () => {
  const storage = { ...oneTrip, easylog_active_trip: tripUnderWay(placeAt(0, 0)) };
  await openApp({ storage, init: phone }, async (page) => {
    await follow(page, [{ ...placeAt(1000, 0), ...exact }]);
    await end(page);
    const { stop } = await activeTrip(page);
    // The driver walks away, and the phone closes the app.
    await follow(page, [{ ...placeAt(1300, 0), ...exact }]);
    await page.clock.fastForward("02:00:00");
    await page.reload();
    await summary(page).waitFor();
    await save(page);
    const [saved] = await stored(page, "easylog_trips");
    assert.deepEqual(
      [saved.distance, saved.end.timestamp, saved.endLocation.latitude],
      [13.3, stop.timestamp, placeAt(1000, 0).latitude],
    );
  });
});

test("Resume Driving goes on with the same trip", async () => {
  const storage = { ...oneTrip, easylog_active_trip: tripUnderWay(placeAt(0, 0)) };
  await openApp({ storage, init: phone }, async (page) => {
    await follow(page, [{ ...placeAt(1000, 0), ...exact }]);
    await end(page);
    await follow(page, [{ ...placeAt(2000, 0), ...exact }]);
    await page.getByRole("button", { name: "Resume Driving" }).click();
    await follow(page, [{ ...placeAt(3000, 0), ...exact }]);
    await end(page);
    await save(page);
    assert.equal((await stored(page, "easylog_trips"))[0].distance, 15.3);
  });
});

test("the finish odometer cannot be below the start", async () => {
  const storage = { ...oneTrip, easylog_active_trip: tripUnderWay(placeAt(0, 0)) };
  await openApp({ storage, init: phone }, async (page) => {
    await end(page);
    await page.getByRole("button", { name: "Adjust" }).click();
    const finish = page.locator('div.fixed input[type="number"]');
    await finish.fill("5022");
    await save(page);
    await page
      .getByRole("alert")
      .getByText("Value cannot be less than start (50,010 km)")
      .waitFor();
    assert.equal((await stored(page, "easylog_trips")).length, 1, "the trip was saved");
    await finish.fill("50030");
    await save(page);
    const [saved] = await stored(page, "easylog_trips");
    assert.deepEqual([saved.end.value, saved.distance], [50030, 20]);
  });
});

test("no suggestion changes the type that the driver has picked", async () => {
  let give;
  const answers = { "predict-trip-tag": () => new Promise((resolve) => (give = resolve)) };
  const suggestion = {
    predictedTripType: "work",
    confidence: 90,
    predictedClient: "Client",
    predictedReason: "Client meeting",
    tags: ["Work"],
  };
  const endWith = async (page, pick) => {
    await end(page);
    await summary(page).waitFor();
    for (let i = 0; i < 50 && !give; i++) await page.waitForTimeout(100);
    await pick();
    give({ prediction: suggestion });
    give = null;
    await page.getByText("AI Suggested Classification").waitFor();
    await save(page);
    const [{ tripType, clientName, notes }] = await stored(page, "easylog_trips");
    await page.getByRole("button", { name: "Done", exact: true }).click();
    return [tripType, clientName, notes];
  };
  const personal = (page) => page.getByRole("button", { name: "Personal", exact: true });
  await openApp({ storage: oneTrip, answers, init: phone }, async (page) => {
    await follow(page, [{ ...placeAt(0, 0), ...exact }]);
    await openStartDialog(page);
    await personal(page).last().click();
    await start(page);
    assert.deepEqual(await endWith(page, () => {}), ["personal", "", ""]);
    await openStartDialog(page);
    await start(page);
    assert.deepEqual(await endWith(page, () => personal(page).last().click()), [
      "personal",
      "",
      "",
    ]);
    // Without a choice the suggestion counts.
    await openStartDialog(page);
    await start(page);
    assert.deepEqual(await endWith(page, () => {}), ["work", "Client", "Client meeting"]);
  });
});

test("the screen stays on again after a look at another app", async () => {
  const storage = { ...oneTrip, easylog_active_trip: tripUnderWay(placeAt(0, 0)) };
  await openApp({ storage, init: phone }, async (page) => {
    const awake = page.getByText("Awake", { exact: true });
    const locksHeld = () => page.evaluate(() => window.phone.locksHeld());
    await awake.waitFor();
    await page.evaluate(() => window.phone.setHidden(true));
    await awake.waitFor({ state: "detached" });
    assert.equal(await locksHeld(), 0);
    await page.evaluate(() => window.phone.setHidden(false));
    await awake.waitFor();
    assert.equal(await locksHeld(), 1);
    await end(page);
    await save(page);
    assert.equal(await locksHeld(), 0, "the screen stays on after the trip");
  });
});

test("the settings say whether the screen stays on", async () => {
  const without = () => delete Navigator.prototype.wakeLock;
  for (const [easylog_wake_lock, init, text] of [
    ["true", phone, "On"],
    ["false", phone, "Off"],
    ["true", without, "Not supported"],
  ]) {
    await openApp({ storage: { ...oneTrip, easylog_wake_lock }, init }, async (page) => {
      await page.getByTitle("Settings").click();
      const line = page
        .getByText("Prevents phone screen sleeping while driving")
        .locator("../../..");
      assert.equal(await line.locator("> span").innerText(), text);
    });
  }
});

test("the start dialog keeps what the driver enters when a car is added", async () => {
  await openApp({ storage: oneTrip, init: phone }, async (page) => {
    await openStartDialog(page);
    const odometer = page.locator('div.fixed input[type="number"]');
    const client = page.getByPlaceholder("e.g. Acme Corp / Airport");
    assert.equal(await odometer.inputValue(), "50010");
    await client.fill("Smith & Co");
    const addCar = async (plate) => {
      await page.locator("div.fixed").getByRole("button", { name: "Add", exact: true }).click();
      await page.getByPlaceholder("e.g. ABC-123").fill(plate);
    };
    await addCar("new-777");
    await page
      .getByPlaceholder("e.g. ABC-123")
      .locator("xpath=following-sibling::button[1]")
      .click();
    assert.equal(await page.locator("div.fixed select").inputValue(), "NEW-777");
    assert.equal(await odometer.inputValue(), "0", "the reading belongs to another car");
    assert.equal(await client.inputValue(), "Smith & Co");
    // A plate that is typed, but not confirmed, counts too.
    await addCar("van-8");
    await odometer.fill("1200");
    await start(page);
    const { registrationNumber, start: reading, clientName } = await activeTrip(page);
    assert.deepEqual(
      [registrationNumber, reading.value, clientName],
      ["VAN-8", 1200, "Smith & Co"],
    );
  });
});

test("a start dialog left open in another window does not replace the running trip", async () => {
  await openApp({ storage: oneTrip, init: phone }, async (page, { context }) => {
    const other = await context.newPage();
    await other.goto(page.url());
    await openStartDialog(other);
    await openStartDialog(page);
    await start(page);
    await follow(page, positions(drive([{ metres: 500, kmh: 50 }]), { accuracy: 5 }));
    const { id, distance } = await activeTrip(page);
    assert.ok(distance > 0.4, `${distance} km`);
    await start(other);
    await other.getByText("A trip is already currently active.").waitFor();
    const running = await activeTrip(other);
    assert.deepEqual([running.id, running.distance], [id, distance]);
  });
});

test("a GPS trip also asks about the kilometres that are missing before it", async () => {
  await openApp({ storage: oneTrip, init: phone }, async (page) => {
    await openStartDialog(page);
    await page.locator('div.fixed input[type="number"]').fill("50200");
    await start(page);
    await page.getByText("Missed Trip Detected").waitFor();
    // The new trip does not wait for the answer.
    const running = await activeTrip(page);
    assert.equal(running.start.value, 50200);
    await page.getByRole("button", { name: "Log Missed Trip" }).click();
    await page.getByRole("button", { name: /Save Trip/ }).click();
    const [missed] = await stored(page, "easylog_trips");
    assert.deepEqual([missed.start.value, missed.end.value, missed.distance], [50010, 50200, 190]);
    assert.ok(Date.parse(missed.end.timestamp) <= Date.parse(running.start.timestamp) + 1000);
    assert.equal((await activeTrip(page)).id, running.id);
  });
});

test("the first reading of a car that was only counted from 0 is no missed trip", async () => {
  const storage = { ...oneTrip, easylog_trips: [trip({ from: 0, distance: 12 })] };
  await openApp({ storage, init: phone }, async (page) => {
    await openStartDialog(page);
    await page.locator('div.fixed input[type="number"]').fill("50200");
    await start(page);
    await page.getByText("Distance Travelled").waitFor();
    assert.equal(await page.getByText("Missed Trip Detected").count(), 0);
  });
});

test("the alerts of a trip arrive when it starts and when it is saved", async () => {
  await openApp({ storage: oneTrip, init: phone }, async (page) => {
    await follow(page, [{ ...placeAt(0, 0), ...exact }]);
    await openStartDialog(page);
    await start(page);
    await follow(page, [{ ...placeAt(5000, 0), ...exact }]);
    assert.deepEqual(await alerts(page), [
      ["Trip started: CAR-1", "GPS tracking is on. Drive safely."],
    ]);
    await end(page);
    await save(page);
    await page.waitForFunction(() => window.phone.alerts.length === 3);
    assert.deepEqual((await alerts(page)).slice(1), [
      ["Trip ended: 5 km", "CAR-1, 1 min, to 5 Test Street, Sydney."],
      [
        "Trip saved: needs verification",
        "5 km (CAR-1). Tap to review Work vs Personal and add a reason.",
      ],
    ]);
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await page.evaluate(() => window.phone.alerts[2].tap());
    await page.getByText(/Trip Verification Queue/).waitFor();
  });
});
