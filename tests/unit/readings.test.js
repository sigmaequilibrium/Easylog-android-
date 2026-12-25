import assert from "node:assert/strict";
import { test } from "node:test";
import { isFirstReading } from "../../src/services/calibration.js";
import {
  lastReadingOf,
  lastReadings,
  renameReading,
  tidyReadings,
} from "../../src/services/readings.js";
import { trip } from "../trip.js";

const reading = (value, day = 5, isCounted = false) => ({
  value,
  timestamp: `2026-01-0${day}T08:00:00.000Z`,
  isCounted,
});
// What stays of a logbook after Archive & Reset.
const archived = (log) => ({ trips: [], readings: lastReadings(log) });

test("the last reading of a car is the end of its last trip, whatever the order", () => {
  const trips = [
    trip({ id: "a", hoursAgo: 9, from: 45200, distance: 20 }),
    trip({ id: "c", hoursAgo: 3, from: 45220, distance: 80.4 }),
    trip({ id: "b", hoursAgo: 6, from: 100, distance: 5, registrationNumber: "van-2" }),
    { ...trip({ id: "d", hoursAgo: 1, from: 99999 }), status: "active", end: undefined },
  ];
  const log = { trips, readings: { "CAR-1": reading(45900) } };
  const { value, timestamp } = lastReadingOf(log, "CAR-1");
  assert.deepEqual([value, timestamp], [45300, trips[1].end.timestamp]);
  assert.equal(lastReadingOf(log, "VAN-2").value, 105);
  for (const unknown of ["NEW-9", "", undefined]) assert.equal(lastReadingOf(log, unknown), null);
});

test("the last reading of every car stays when the trips are archived", () => {
  const trips = [
    trip({ id: "a", from: 45200, distance: 100 }),
    trip({ id: "b", from: 800, registrationNumber: "VAN-2" }),
    trip({ id: "c", from: 5, registrationNumber: undefined }),
  ];
  const once = archived({ trips, readings: { "CAR-1": reading(45000), "OLD-1": reading(7) } });
  assert.deepEqual(Object.keys(once.readings).sort(), ["CAR-1", "OLD-1", "VAN-2"]);
  assert.deepEqual(
    ["CAR-1", "VAN-2", "OLD-1"].map((plate) => lastReadingOf(once, plate).value),
    [45300, 820, 7],
  );
  assert.deepEqual(archived(once), once, "a second archive changes nothing");
});

test("after an archive a calibration still knows whether the odometer was ever entered", () => {
  const known = archived({ trips: [trip({ from: 45200, distance: 100 })], readings: {} });
  assert.equal(isFirstReading("CAR-1", 45350, known), false);
  const counted = archived({ trips: [trip({ from: 0, distance: 60 })], readings: {} });
  assert.equal(isFirstReading("CAR-1", 85000, counted), true);
  assert.equal(isFirstReading("CAR-1", 65, counted), false, "a new car");
  // The count goes on after the archive.
  const goesOn = { ...counted, trips: [trip({ from: 60, distance: 40 })] };
  assert.equal(isFirstReading("CAR-1", 85000, goesOn), true);
  const calibrated = trip({ id: "b", hoursAgo: 1, from: 100, distance: 0, isCalibration: true });
  const later = archived({ ...goesOn, trips: [calibrated, ...goesOn.trips] });
  assert.equal(isFirstReading("CAR-1", 300, later), false);
});

test("a kept reading goes to the new plate, and the newer one of two stays", () => {
  const [older, newer, other] = [reading(100, 2), reading(500, 4), reading(9)];
  assert.deepEqual(renameReading({ "CAR-1": older, "VAN-2": other }, "CAR-1", "NEW-1"), {
    "VAN-2": other,
    "NEW-1": older,
  });
  for (const readings of [
    { "CAR-1": older, "NEW-1": newer },
    { "CAR-1": newer, "NEW-1": older },
  ]) {
    assert.deepEqual(renameReading(readings, "CAR-1", "NEW-1"), { "NEW-1": newer });
  }
  assert.deepEqual(renameReading({ "VAN-2": other }, "CAR-1", "NEW-1"), { "VAN-2": other });
  assert.deepEqual(renameReading({ "CAR-1": older }, "CAR-1", "CAR-1"), { "CAR-1": older });
});

test("what is no reading is left out", () => {
  const good = reading(100);
  const odd = { a: 5, b: null, c: { ...good, value: "5" }, d: { value: 5 }, "CAR-1": good };
  assert.deepEqual(tidyReadings(odd), { "CAR-1": good });
  for (const none of [undefined, null, "text", 5, []]) assert.deepEqual(tidyReadings(none), {});
});
