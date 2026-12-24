process.env.TZ = "Australia/Sydney";
import assert from "node:assert/strict";
import { test } from "node:test";
import { formToTrip, tripToForm } from "../../src/services/tripForm.js";
import { convertTrip } from "../../src/utils/units.js";
import { trip } from "../trip.js";

const edit = (opened, changes, newest) =>
  formToTrip({ ...tripToForm(opened), ...changes }, opened, newest);

// As it is in the storage, where nothing is undefined.
const stored = (value) => JSON.parse(JSON.stringify(value));

test("editing only the note changes nothing else", () => {
  const tracked = trip({ from: 5000, distance: 12.4, routeCoordinates: [[1, 2]] });
  tracked.start.timestamp = "2026-02-09T13:45:30.123Z";
  tracked.start.imageUrl = "photo";
  const calibration = trip({
    from: 5020,
    distance: 0,
    isCalibration: true,
    calibrationDrift: -8,
    calibrationReason: "Monthly",
  });
  calibration.end.value = 5012;
  const zero = trip({ from: 0, distance: 0 });
  for (const opened of [tracked, trip({ distance: 0.4 }), calibration, zero]) {
    const result = edit(opened, { notes: "new note" });
    assert.deepEqual(stored(result), { trip: { ...opened, notes: "new note" } });
  }
});

test("a converted trip keeps its exact numbers", () => {
  const miles = convertTrip(trip({ from: 45200, distance: 45 }), "km", "mi");
  assert.equal(tripToForm(miles).startOdometer, "28086");
  const personal = edit(miles, { tripType: "personal" }).trip;
  assert.deepEqual(stored(personal), { ...miles, tripType: "personal" });
});

test("a corrected reading gives the new distance", () => {
  const opened = trip({ from: 5000, distance: 12.4 });
  assert.equal(edit(opened, { endOdometer: "5030" }).trip.distance, 30);
  assert.equal(edit(opened, { startOdometer: "4990" }).trip.distance, 22);
  const shifted = edit(opened, { startOdometer: "6000", endOdometer: "6012" }).trip;
  assert.equal(shifted.distance, 12.4, "the readings are as far apart as before");
  assert.deepEqual([shifted.start.value, shifted.end.value], [6000, 6012]);
});

test("the end is never below the start, except at a calibration", () => {
  const error = "End odometer cannot be less than start odometer.";
  assert.deepEqual(edit(trip({ from: 5000 }), { endOdometer: "4999" }), { error });
  const calibration = trip({ from: 5000, isCalibration: true, calibrationDrift: 20 });
  const { trip: lower } = edit(calibration, { endOdometer: "4990" });
  assert.deepEqual([lower.calibrationDrift, lower.distance], [-10, 0]);
});

test("a trip without an end stays open, one with an end at 0 does not", () => {
  const { end, distance, ...open } = trip();
  const saved = edit(open, { notes: "x" }).trip;
  assert.deepEqual([saved.status, saved.end, saved.distance], ["active", undefined, undefined]);
  const finished = edit(open, { endOdometer: "10020", endTime: "2026-02-10T09:00" }).trip;
  assert.deepEqual([finished.status, finished.distance], ["completed", 20]);
  assert.equal(finished.end.timestamp, "2026-02-09T22:00:00.000Z");
  assert.equal(
    formToTrip({ ...tripToForm(), startOdometer: "0", endOdometer: "0" }).trip.end.value,
    0,
  );
});

test("a new trip needs a start reading", () => {
  const form = tripToForm(undefined, ["CAR-1"]);
  assert.equal(form.registrationNumber, "CAR-1");
  assert.equal(tripToForm(undefined, ["CAR-1", "VAN-2"]).registrationNumber, "");
  assert.deepEqual(formToTrip(form), { error: "Start odometer value is required." });
  const { trip: made } = formToTrip({ ...form, startOdometer: "100", endOdometer: "130" });
  assert.deepEqual(
    [made.distance, made.status, made.verificationStatus, made.tripType, made.registrationNumber],
    [30, "completed", "verified", "work", "CAR-1"],
  );
  assert.match(made.id, /^[\da-f-]{36}$/);
});

test("what changed while the editor was open stays", () => {
  const opened = trip({ endLocation: { latitude: 1, longitude: 1, address: "1.0000°, 1.0000°" } });
  const newest = {
    ...opened,
    endLocation: { ...opened.endLocation, address: "2 Church St" },
    notes: "from a second window",
  };
  const { trip: saved } = edit(opened, { clientName: "Smith" }, newest);
  assert.deepEqual(stored(saved), { ...newest, clientName: "Smith" });
});
