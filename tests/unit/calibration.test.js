import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildCalibrationTrip,
  isFirstReading,
  renameCalibration,
} from "../../src/services/calibration.js";
import { trip } from "../trip.js";
import { useStorage } from "./storage.js";

const calibrate = (reading, logbookReading, trips, unit = "km") =>
  buildCalibrationTrip(
    "CAR-1",
    reading,
    logbookReading,
    undefined,
    "Monthly",
    unit,
    isFirstReading("CAR-1", reading, { trips, readings: {} }),
  );

test("the first reading of a car is a starting point and no distance", () => {
  const counted = [
    trip({ id: "b", hoursAgo: 2, from: 20, distance: 40 }),
    trip({ id: "a", hoursAgo: 9, from: 0, distance: 20 }),
  ];
  const otherCar = trip({ id: "c", from: 85000, registrationNumber: "VAN-2" });
  for (const [trips, last] of [
    [[], 0],
    [[otherCar], 0],
    [counted, 60],
    [[...counted, otherCar], 60],
  ]) {
    const first = calibrate(85000, last, trips);
    assert.deepEqual(
      [first.start.value, first.end.value, first.distance, first.calibrationDrift],
      [85000, 85000, 0, 0],
    );
    assert.equal(first.isCalibration, true);
    assert.equal(
      first.notes,
      "Monthly (First reading of this car: the logbook starts at 85000 km)",
    );
  }
});

test("a later calibration logs the gap as personal", () => {
  const realReading = [trip({ from: 85000, distance: 20 })];
  const afterCalibration = [
    trip({ id: "b", hoursAgo: 2, from: 40, distance: 20 }),
    { ...calibrate(40, 0, []), start: { value: 40, timestamp: "2026-01-01T00:00:00Z" } },
  ];
  const newCar = [trip({ from: 0, distance: 3000 })];
  const typedLater = [
    trip({ id: "b", hoursAgo: 2, from: 85000, distance: 20 }),
    trip({ id: "a", hoursAgo: 9, from: 0, distance: 20 }),
  ];
  for (const [trips, last, reading, gap] of [
    [realReading, 85020, 85050, 30],
    [realReading, 85020, 185020, 100000],
    [afterCalibration, 60, 260, 200],
    [newCar, 3000, 3100, 100],
    [typedLater, 85020, 85050, 30],
  ]) {
    const later = calibrate(reading, last, trips);
    assert.deepEqual([later.distance, later.calibrationDrift], [gap, gap]);
    assert.deepEqual([later.start.value, later.end.value], [last, reading]);
    assert.equal(later.tripType, "personal");
  }
});

test("a lower dashboard logs no distance, and the note has the unit of the user", () => {
  const lower = calibrate(85010, 85020, [trip({ from: 85000 })], "mi");
  assert.deepEqual([lower.distance, lower.calibrationDrift], [0, -10]);
  assert.match(lower.notes, /adjusted -10 mi vs GPS estimate/);
  assert.match(calibrate(500, 0, [], "mi").notes, /starts at 500 mi\)$/);
});

test("the calibration of a car moves to its new plate, and the newer one of two stays", () => {
  const older = JSON.stringify({ lastCalibrationDate: "2026-01-05T00:00:00.000Z" });
  const newer = JSON.stringify({ lastCalibrationDate: "2026-02-03T00:00:00.000Z" });
  const rename = (records, from = "CAR-1", to = "NEW-1") => {
    const items = useStorage(records);
    renameCalibration(from, to);
    return Object.fromEntries(items);
  };
  assert.deepEqual(rename({ "easylog_calibration_CAR-1": older }), {
    "easylog_calibration_NEW-1": older,
  });
  for (const [from, to] of [
    [older, newer],
    [newer, older],
  ]) {
    assert.deepEqual(
      rename({ "easylog_calibration_CAR-1": from, "easylog_calibration_NEW-1": to }),
      { "easylog_calibration_NEW-1": newer },
    );
  }
  const other = { "easylog_calibration_VAN-2": older };
  assert.deepEqual(rename(other), other);
  assert.deepEqual(rename(other, "VAN-2", "VAN-2"), other);
});
