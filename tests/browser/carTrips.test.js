// Trips that the car's Bluetooth, a link or a beacon starts and ends.
import assert from "node:assert/strict";
import { test } from "node:test";
import { drive, placeAt, positions } from "../drive.js";
import { now, openApp, stored, trip } from "./app.js";
import {
  alerts,
  connectCar,
  disconnectCar,
  follow,
  phone,
  tripUnderWay,
  twoCars,
} from "./phone.js";

const storage = { ...twoCars, easylog_trips: [trip({ from: 50000, distance: 10 })] };
const reviewed = {
  ...storage,
  easylog_bt_config: { ...twoCars.easylog_bt_config, autoEndTrip: false },
};
const exact = { accuracy: 5, speed: 10 };
const activeTrip = (page) => stored(page, "easylog_active_trip");
const trips = (page) => stored(page, "easylog_trips");
const waitForTrips = (page, count) =>
  page.waitForFunction((n) => JSON.parse(localStorage.easylog_trips).length === n, count);
const openLink = (page, query) => page.goto(new URL(`/?${query}`, page.url()).href);

const addressOf = (request) => {
  const { searchParams } = new URL(request.url());
  return { address: `Street at ${Number(searchParams.get("lat")).toFixed(4)}` };
};
const answers = { "reverse-geocode": addressOf };
const streetAt = ({ latitude }) => `Street at ${latitude.toFixed(4)}`;

test("the car records a whole drive by itself", async () => {
  const seconds = drive([{ metres: 1200, kmh: 60 }, { wait: 20 }, { metres: 800, kmh: 50 }]);
  await openApp({ storage, answers, init: phone }, async (page) => {
    await connectCar(page);
    const { start } = await activeTrip(page);
    await follow(page, positions(seconds, { drift: 3, jitter: 1, accuracy: 8 }));
    await disconnectCar(page);
    await waitForTrips(page, 2);
    assert.equal(await activeTrip(page), null);
    const [saved] = await trips(page);
    assert.ok(Math.abs(saved.distance - 2) <= 0.1, `${saved.distance} km`);
    assert.deepEqual(
      [saved.registrationNumber, saved.start.value, saved.start.timestamp],
      ["CAR-1", 50010, start.timestamp],
    );
    assert.equal(saved.verificationStatus, "pending");
    assert.ok(Math.abs(saved.startLocation.latitude - placeAt(0, 0).latitude) < 0.0002);
    // The alerts wait for the address of the end.
    await page.waitForFunction(() => window.phone.alerts.length === 3);
    const { address } = (await trips(page))[0].endLocation;
    assert.equal(address, streetAt(saved.endLocation));
    assert.deepEqual(
      (await alerts(page)).map(([title]) => title),
      ["Trip started: CAR-1", "Trip ended: 2 km", "Trip saved: needs verification"],
    );
  });
});

test("the end link ends a trip where the car is", async () => {
  const [from, to] = [placeAt(0, 0), placeAt(5000, 0)];
  const running = { ...storage, easylog_active_trip: tripUnderWay(from) };
  await openApp({ storage: running, answers, init: phone }, async (page) => {
    await follow(page, [{ ...to, ...exact }]);
    await openLink(page, "action=end_trip");
    await waitForTrips(page, 2);
    await page.waitForFunction(
      (text) => localStorage.easylog_trips.includes(text),
      `"endLocation":{"latitude":${to.latitude}`,
    );
    const [saved] = await trips(page);
    assert.equal(saved.distance, 17.3);
    assert.equal(await activeTrip(page), null);
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await page.getByRole("main").getByText(streetAt(to)).waitFor();
  });
});

test("the start link leaves a running trip alone", async () => {
  const running = tripUnderWay(placeAt(0, 0));
  await openApp({ storage: { ...storage, easylog_active_trip: running } }, async (page) => {
    await openLink(page, "action=start_trip&vehicle=CAR-2");
    await page.getByText("A trip is already currently active.").waitFor();
    assert.deepEqual(await activeTrip(page), JSON.parse(JSON.stringify(running)));
  });
});

test("the start link takes the car and its usual type from the link", async () => {
  await openApp({ storage, init: phone }, async (page) => {
    await openLink(page, "action=start_trip&vehicle=CAR-2&device=Mazda");
    await page.getByText("Distance Travelled").waitFor();
    const { registrationNumber, tripType } = await activeTrip(page);
    assert.deepEqual([registrationNumber, tripType], ["CAR-2", "personal"]);
  });
});

test("the start link works on when the car has got another plate", async () => {
  const link = "action=start_trip&vehicle=OLD-1&device=Toyota%20BT&mac=28%3A56%3A5A%3A11%3A42%3AF1";
  await openApp({ storage, init: phone }, async (page) => {
    await openLink(page, link);
    await page.getByText("Distance Travelled").waitFor();
    const { registrationNumber, start } = await activeTrip(page);
    assert.deepEqual([registrationNumber, start.value], ["CAR-1", 50010]);
    assert.deepEqual(await stored(page, "easylog_vehicles"), ["CAR-1", "CAR-2"]);
  });
});

test("a device of no car starts no trip, also when a plate comes with it", async () => {
  await openApp({ storage, init: phone }, async (page) => {
    const refused = page.getByText('"JBL Flip 5" belongs to no car, so no trip was started.');
    await openLink(page, "action=start_trip&vehicle=CAR-1&device=JBL%20Flip%205");
    await refused.waitFor();
    await page.clock.fastForward(5000);
    await refused.waitFor({ state: "detached" });
    await page.evaluate(() => window.EasyLogNative.onBluetoothConnected("JBL Flip 5", "CAR-1"));
    await refused.waitFor();
    assert.equal(await activeTrip(page), null);
  });
});

test("no link and no car starts a trip in Passenger Mode", async () => {
  const passenger = { ...storage, easylog_passenger_mode: "true" };
  await openApp({ storage: passenger, init: phone }, async (page) => {
    await openLink(page, "action=start_trip&vehicle=CAR-2");
    await page.getByText(/^Passenger Mode is active\./).waitFor();
    await connectCar(page);
    await page.waitForTimeout(300);
    assert.equal(await activeTrip(page), null);
  });
});

test("the beacon in the car ends the trip when it goes off", async () => {
  await openApp({ storage, init: phone }, async (page) => {
    await follow(page, [{ ...placeAt(0, 0), ...exact }]);
    await page.getByText("Car Bluetooth").first().click();
    await page.getByRole("button", { name: /BLE/ }).first().click();
    await page.getByRole("button", { name: /Pair/ }).last().click();
    await page.getByText("Connected to Car beacon").first().waitFor();
    await page.getByLabel("Close modal").click();
    await page.getByRole("button", { name: /Start GPS Trip/ }).click();
    await page.getByRole("button", { name: /Start Live GPS Tracking/ }).click();
    await follow(page, [{ ...placeAt(2000, 0), ...exact }]);
    await page.evaluate(() => window.phone.turnBeaconOff());
    await waitForTrips(page, 2);
    assert.equal((await trips(page))[0].distance, 2);
  });
});

test("switching the ignition on for a moment is no trip", async () => {
  await openApp({ storage, init: phone }, async (page) => {
    // In the garage the phone has no position.
    await connectCar(page);
    await page.getByText("Distance Travelled").waitFor();
    await page.clock.fastForward(5000);
    await disconnectCar(page);
    await page.getByText("The car did not move, so no trip was saved.").waitFor();
    await page.clock.fastForward(60000);
    assert.equal(await activeTrip(page), null);
    assert.equal((await trips(page)).length, 1);
  });
});

test("a change to another car within a minute makes two trips", async () => {
  // Without Bluetooth in the app: only links start and end the trips.
  const { easylog_bt_config, ...onlyLinks } = storage;
  await openApp({ storage: onlyLinks, answers, init: phone }, async (page) => {
    const drive = (from, to) =>
      follow(page, [
        { ...placeAt(from, 0), ...exact },
        { ...placeAt(to, 0), ...exact },
      ]);
    await openLink(page, "action=start_trip&vehicle=CAR-1");
    await page.getByText("Distance Travelled").waitFor();
    await drive(0, 2000);
    await openLink(page, "action=end_trip");
    await page.getByRole("heading", { name: "Trip Completed" }).waitFor();
    await page.clock.fastForward(20000);
    await openLink(page, "action=start_trip&vehicle=CAR-2");
    await waitForTrips(page, 2);
    await drive(2000, 5000);
    const [first] = await trips(page);
    const second = await activeTrip(page);
    assert.deepEqual([first.registrationNumber, first.distance], ["CAR-1", 2]);
    assert.deepEqual(
      [second.registrationNumber, second.start.value, second.distance.toFixed(1)],
      ["CAR-2", 0, "3.0"],
    );
  });
});

// The car disconnects when the phone does not know where it is. It finds out when the test calls
// findPlace.
const disconnectWithoutPosition = async (page) => {
  await page.evaluate(() => {
    navigator.geolocation.getCurrentPosition = (onPosition) => {
      window.answer = onPosition;
    };
  });
  await disconnectCar(page);
  await page.waitForFunction(() => window.answer);
};
const findPlace = (page, place) =>
  page.evaluate((coords) => window.answer({ coords, timestamp: Date.now() }), {
    ...place,
    ...exact,
  });
const driving = { ...storage, easylog_active_trip: tripUnderWay(placeAt(0, 0)) };

test("a short break in the connection does not end the trip while a position is awaited", async () => {
  await openApp({ storage: driving, init: phone }, async (page) => {
    await disconnectWithoutPosition(page);
    await connectCar(page);
    await findPlace(page, placeAt(1000, 0));
    await page.waitForTimeout(300);
    assert.equal((await trips(page)).length, 1, "the trip was ended");
    const { distance, stop } = await activeTrip(page);
    assert.deepEqual([distance.toFixed(1), stop], ["13.3", undefined]);
  });
});

test("a car that was only switched on for a moment leaves no trip when another one follows", async () => {
  await openApp({ storage, init: phone }, async (page) => {
    await connectCar(page);
    await disconnectWithoutPosition(page);
    await connectCar(page, "Mazda", null);
    await page.getByText("Auto-tracking started for CAR-2").waitFor();
    assert.equal((await activeTrip(page)).registrationNumber, "CAR-2");
    assert.equal((await trips(page)).length, 1);
  });
});

test("the place where the phone is a little after the end counts, a later one does not", async () => {
  for (const [wait, distance, end] of [
    ["00:20", 13.3, placeAt(1000, 0)],
    ["01:00:00", 12.3, placeAt(0, 0)],
  ]) {
    await openApp({ storage: driving, init: phone }, async (page) => {
      const endedAt = await page.evaluate(() => Date.now());
      await disconnectWithoutPosition(page);
      // Asleep in the driver's pocket.
      await page.clock.fastForward(wait);
      await findPlace(page, placeAt(1000, 0));
      await waitForTrips(page, 2);
      const [saved] = await trips(page);
      assert.deepEqual([saved.distance, saved.endLocation.latitude], [distance, end.latitude]);
      const late = Date.parse(saved.end.timestamp) - endedAt;
      assert.ok(late >= 0 && late < 10000, `ended ${late} ms after the car had disconnected`);
    });
  }
});

test("a trip that the car has ended keeps its end when the app is closed at that moment", async () => {
  await openApp({ storage: driving, init: phone }, async (page) => {
    await disconnectWithoutPosition(page);
    assert.equal(await page.getByRole("heading", { name: "Trip Completed" }).count(), 0);
    const { stop } = await activeTrip(page);
    await page.reload();
    await page.getByRole("heading", { name: "Trip Completed" }).waitFor();
    await page.getByRole("button", { name: /Save to Logbook/ }).click();
    const [saved] = await trips(page);
    assert.deepEqual([saved.end.timestamp, saved.distance], [stop.timestamp, 12.3]);
  });
});

test("the form for a new trip goes to the trip that the car has started meanwhile", async () => {
  await openApp({ storage, init: phone }, async (page) => {
    await follow(page, [{ ...placeAt(0, 0), ...exact }]);
    await page.getByRole("button", { name: /Start GPS Trip/ }).click();
    await page.getByPlaceholder("e.g. Acme Corp / Airport").fill("Smith & Co");
    await connectCar(page);
    await follow(page, [{ ...placeAt(300, 0), ...exact }]);
    const before = await activeTrip(page);
    await page.getByRole("button", { name: /Start Live GPS Tracking/ }).click();
    const { clientName, ...after } = await activeTrip(page);
    assert.equal(clientName, "Smith & Co");
    assert.deepEqual(
      [after.id, after.start.timestamp, after.distance, after.triggerSource],
      [before.id, before.start.timestamp, before.distance, "bluetooth"],
    );
    await disconnectCar(page);
    await waitForTrips(page, 2);
    assert.equal((await trips(page))[0].clientName, "Smith & Co");
  });
});

test("a trip that nobody has reviewed is saved when the car starts the next one", async () => {
  await openApp({ storage: reviewed, answers, init: phone }, async (page) => {
    await connectCar(page);
    await follow(page, [
      { ...placeAt(0, 0), ...exact },
      { ...placeAt(4000, 0), ...exact },
    ]);
    await disconnectCar(page);
    await page.getByRole("heading", { name: "Trip Completed" }).waitFor();
    const { stop } = await activeTrip(page);
    // The alert waits for the address of the end.
    await page.waitForFunction(() => window.phone.alerts.length === 2);
    const ended = (await alerts(page)).at(-1);
    assert.match(ended[1], /Open the app to review and save it\.$/);
    // The next morning, with the phone at home.
    await page.clock.fastForward("14:00:00");
    await follow(page, [{ ...placeAt(4100, 0), ...exact }]);
    await connectCar(page);
    await waitForTrips(page, 2);
    const [saved] = await trips(page);
    assert.deepEqual(
      [saved.distance, saved.end.timestamp, saved.endLocation.latitude],
      [4, stop.timestamp, placeAt(4000, 0).latitude],
    );
    assert.equal(saved.verificationStatus, "pending");
    const next = await activeTrip(page);
    assert.notEqual(next.id, saved.id);
    assert.deepEqual([next.distance, next.start.value], [0, 50014]);
    assert.ok(Date.parse(next.start.timestamp) - now.getTime() > 14 * 3600000);
  });
});

test("what the driver has entered about a drive is saved when the car starts the next one", async () => {
  await openApp({ storage: driving, answers, init: phone }, async (page) => {
    const running = await activeTrip(page);
    await page.getByRole("button", { name: /End Trip/ }).click();
    await page.getByPlaceholder("e.g. Acme Corp").fill("Smith & Co");
    // The car connects again while the driver is still parked and typing.
    await connectCar(page);
    await page.getByText("A trip is already currently active.").waitFor();
    await page.getByRole("heading", { name: "Trip Completed" }).waitFor();
    await page.clock.fastForward("01:00:00");
    await connectCar(page);
    await waitForTrips(page, 2);
    const [saved] = await trips(page);
    assert.deepEqual([saved.id, saved.clientName], [running.id, "Smith & Co"]);
    assert.notEqual((await activeTrip(page)).id, running.id);
  });
});

test("a trip that the car starts at home is a private one", async () => {
  const home = { name: "Home", address: "1 Home Street", ...placeAt(0, 0), radiusMeters: 250 };
  const atHome = { ...storage, easylog_home_work_config: { home } };
  await openApp({ storage: atHome, init: phone }, async (page) => {
    await connectCar(page);
    assert.equal((await activeTrip(page)).tripType, "work");
    await follow(page, [{ ...placeAt(10, 0), ...exact }]);
    assert.equal((await activeTrip(page)).tripType, "personal");
  });
});
