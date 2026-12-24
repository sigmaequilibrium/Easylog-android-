import assert from "node:assert/strict";
import { test } from "node:test";
import { convertTrip } from "../../src/utils/units.js";
import { trip } from "../trip.js";

test("distance, odometer readings and calibration drift are converted", () => {
  const calibration = trip({
    from: 45200,
    distance: 100,
    isCalibration: true,
    calibrationDrift: -8,
  });
  const miles = convertTrip(calibration, "km", "mi");
  assert.deepEqual(
    [miles.start.value, miles.end.value, miles.distance, miles.calibrationDrift],
    [28085.97, 28148.11, 62.14, -4.97],
  );
  assert.equal(miles.notes, calibration.notes);
  assert.equal("calibrationDrift" in convertTrip(trip(), "km", "mi"), false);
});

test("the distance of a trip that waits to be saved is converted too", () => {
  const stop = { timestamp: "2026-02-10T09:30:00.000Z", distance: 100, byCar: true };
  assert.deepEqual(convertTrip({ ...trip(), stop }, "km", "mi").stop, { ...stop, distance: 62.14 });
});

test("there and back gives the same numbers within a tenth", () => {
  for (let distance = 0; distance < 400; distance += 0.7) {
    const from = Math.round(distance * 777);
    let there = trip({ from, distance: Math.round(distance * 10) / 10 });
    const before = there;
    for (let times = 0; times < 3; times++) {
      there = convertTrip(convertTrip(there, "km", "mi"), "mi", "km");
    }
    for (const read of [(t) => t.distance, (t) => t.start.value, (t) => t.end.value]) {
      assert.ok(
        Math.abs(read(there) - read(before)) < 0.1,
        `${read(before)} became ${read(there)}`,
      );
    }
  }
});

test("a trip without a finish or a distance stays one", () => {
  const { end, distance, ...open } = trip({ from: 100 });
  const miles = convertTrip(open, "km", "mi");
  assert.deepEqual([miles.start.value, miles.end, miles.distance], [62.14, undefined, undefined]);
  assert.equal(convertTrip(null, "km", "mi"), null);
  const same = trip();
  assert.equal(convertTrip(same, "km", "km"), same);
});
