import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createBackup,
  describeRestore,
  readBackup,
  readSettings,
  restoreBackup,
} from "../../src/services/backupFile.js";
import { addFix } from "../../src/services/distance.js";
import { lastReadingOf } from "../../src/services/readings.js";
import { SAMPLE_TRIPS } from "../../src/services/sampleTrips.js";
import { runningTrip, trip } from "../trip.js";
import { createStorage } from "./storage.js";

const ids = (trips) => trips.map(({ id }) => id);
const withPhoto = (made, photo) => ({ ...made, end: { ...made.end, imageUrl: photo } });
const running = runningTrip({ distance: 14.6 });
const log = (parts) => ({
  trips: [],
  activeTrip: null,
  vehicles: [],
  readings: {},
  unit: "km",
  ...parts,
});
const throughFile = (backup) => readBackup(JSON.parse(JSON.stringify(backup)));

test("only a file with trips is a backup", () => {
  for (const content of [
    null,
    5,
    "text",
    [],
    {},
    { foo: 1 },
    { history: [] },
    { settings: {} },
    [{ name: "Milk" }],
    { history: [{ url: "https://example.com" }] },
    { history: "none", activeTrip: null },
    [trip(), { name: "Milk" }],
    [{ id: "a", start: { value: 5, timestamp: "yesterday" } }],
    [{ id: "a", start: { value: null, timestamp: "2026-01-01T00:00:00Z" } }],
    { history: [trip()], activeTrip: { name: "Milk" } },
  ]) {
    assert.equal(readBackup(content), null, JSON.stringify(content));
  }
});

test("an odd field in one trip does not make the whole file useless", () => {
  const { start } = trip();
  for (const [changes, field, expected] of [
    [{ distance: "20.4" }, "distance", 20.4],
    [{ routeCoordinates: [["north", "south"]] }, "routeCoordinates", []],
    [{ notes: { text: "no text" } }, "notes", undefined],
    [{ end: { value: 5 } }, "end", { value: 5, timestamp: start.timestamp }],
  ]) {
    const { trips } = throughFile([trip({ id: "good" }), { ...trip({ id: "odd" }), ...changes }]);
    assert.deepEqual(ids(trips), ["good", "odd"]);
    assert.equal(JSON.stringify(trips[1][field]), JSON.stringify(expected), field);
  }
});

test("older files are read too", () => {
  const list = readBackup([trip({ id: "a" }), trip({ id: "b" })]);
  assert.deepEqual([ids(list.trips), list.unit, list.settings], [["a", "b"], null, null]);
  const archive = readBackup({
    timestamp: "2025-07-01T00:00:00Z",
    history: [trip({ id: "a" }), ...SAMPLE_TRIPS],
    activeTrip: null,
    settings: { vehicles: ["ABC-123", "CAR-1", "VAN-2", "XYZ-999"], distanceUnit: "mi" },
  });
  assert.deepEqual(ids(archive.trips), ["a"], "the samples stay behind");
  assert.deepEqual([archive.vehicles, archive.unit], [["CAR-1", "VAN-2"], "mi"]);
});

test("a file holds everything that is needed to go on", () => {
  const now = log({
    trips: [withPhoto(trip({ id: "a" }), "photo")],
    activeTrip: { ...running, trackingMode: "camera" },
    vehicles: ["ABC-123", "CAR-1"],
    readings: { "ABC-123": { value: 800, timestamp: "2026-01-05T00:00:00Z", isCounted: true } },
    unit: "mi",
  });
  const backup = throughFile(createBackup(now, { easylog_tracking_mode: "camera" }));
  const restored = restoreBackup(log(), backup);
  assert.deepEqual(JSON.parse(JSON.stringify(restored)), JSON.parse(JSON.stringify(now)));
  assert.deepEqual(backup.settings, { easylog_tracking_mode: "camera" });
});

test("a drive that was recorded when the backup was made ends where it was then", () => {
  const timestamp = "2026-02-10T08:30:00.000Z";
  const fix = { latitude: -33.8, longitude: 151.1, accuracy: 5, time: Date.parse(timestamp) };
  const stopOf = (activeTrip, unit = "km") => {
    const backup = throughFile({ ...createBackup(log({ activeTrip, unit })), timestamp });
    const restored = restoreBackup(log(), backup);
    const { stop, ...trip } = restored.activeTrip;
    assert.deepEqual(trip, JSON.parse(JSON.stringify(activeTrip)));
    assert.equal(restored.unit, unit);
    return stop;
  };
  const { location, ...stop } = stopOf(addFix({ ...running, distance: 3.04 }, fix, "km"));
  assert.deepEqual(stop, { timestamp, distance: 3, byCar: false });
  assert.deepEqual([location.latitude, location.timestamp], [-33.8, timestamp]);
  const anHourAgo = addFix(running, { ...fix, time: fix.time - 3600000 }, "km");
  assert.equal(stopOf(anHourAgo).timestamp, "2026-02-10T07:30:00.000Z");
  assert.equal(stopOf(running, "mi").timestamp, timestamp, "never had a position");
});

test("a trip that has ended since the backup was made keeps its end", () => {
  const finished = trip({ id: "running", distance: 40 });
  const now = log({ trips: [finished, trip({ id: "b" })] });
  const backup = throughFile(
    createBackup(log({ trips: [trip({ id: "a" })], activeTrip: running })),
  );
  const { trips, activeTrip } = restoreBackup(now, backup);
  assert.deepEqual([ids(trips), trips[0], activeTrip], [["running", "a"], finished, null]);
  assert.ok(
    describeRestore(now, backup).includes(
      "A trip that was still running in the backup has ended since then. It stays as it is now.",
    ),
  );
  const next = { ...running, id: "next" };
  const later = restoreBackup({ ...now, activeTrip: next }, { ...backup, unit: "mi" });
  assert.deepEqual([ids(later.trips), later.activeTrip.id], [["running", "a"], "next"]);
  assert.equal(later.trips[0].distance, 24.85, "converted");
});

test("the settings in a file are all but the secret key, and only those come back", () => {
  const storage = createStorage({
    easylog_trips: [trip()],
    easylog_active_trip: running,
    easylog_backups: [],
    easylog_vehicles: ["CAR-1"],
    easylog_unit: "km",
    easylog_own_data: "true",
    easylog_gemini_key: "secret",
    snaplog_trips: [],
    other_app: "x",
    easylog_bt_config: { enabled: true },
    "easylog_calibration_CAR-1": { lastCalibrationOdometer: 5 },
    easylog_tracking_mode: "camera",
    snaplog_place_rules: [],
  });
  const settings = readSettings(storage);
  assert.deepEqual(Object.keys(settings).sort(), [
    "easylog_bt_config",
    "easylog_calibration_CAR-1",
    "easylog_tracking_mode",
    "snaplog_place_rules",
  ]);
  const stored = { ...settings, easylog_gemini_key: "x", easylog_trips: "[]", other: "y", n: 5 };
  assert.deepEqual(throughFile({ history: [trip()], settings: { stored } }).settings, settings);
});

test("a restored backup keeps photos, cars and the running trip that it does not have", () => {
  const now = log({
    trips: [withPhoto(trip({ id: "a" }), "photo a"), withPhoto(trip({ id: "gone" }), "photo b")],
    activeTrip: running,
    vehicles: ["CAR-1", "NEW-9"],
  });
  const backup = readBackup([trip({ id: "a", notes: "from the file" }), trip({ id: "old" })]);
  const { trips, activeTrip, vehicles, unit } = restoreBackup(now, backup);
  assert.deepEqual(ids(trips), ["a", "old"]);
  assert.deepEqual([trips[0].notes, trips[0].end.imageUrl], ["from the file", "photo a"]);
  assert.equal(activeTrip, running);
  assert.deepEqual([vehicles, unit], [["CAR-1", "NEW-9"], "km"]);
  assert.deepEqual(describeRestore(now, backup), [
    "In your logbook now: 2 trips.",
    "In the backup: 2 trips.",
    "The backup replaces your current trips. A snapshot of them is taken first, without photos.",
    "Not in the backup: 1 trip with photos. These photos will be lost.",
    "The running trip goes on.",
    "The file does not say its unit. Its numbers will count as kilometers.",
  ]);
});

test("a photo in the file wins over the current one", () => {
  const now = log({ trips: [withPhoto(trip({ id: "a" }), "now")] });
  const backup = readBackup([withPhoto(trip({ id: "a" }), "file")]);
  assert.equal(restoreBackup(now, backup).trips[0].end.imageUrl, "file");
});

test("the running trip in a file is used only when none is running now", () => {
  const backup = readBackup({ history: [trip()], activeTrip: { ...running, id: "from the file" } });
  assert.equal(restoreBackup(log(), backup).activeTrip.id, "from the file");
  assert.equal(restoreBackup(log({ activeTrip: running }), backup).activeTrip.id, "running");
  const linesAbout = (now, file) =>
    describeRestore(now, file).filter((line) => line.includes("running"));
  assert.deepEqual(linesAbout(log(), backup), [
    "The backup also has a running trip. It ends where it was then, and you can review it.",
  ]);
  assert.deepEqual(linesAbout(log({ activeTrip: running }), backup), [
    "The running trip goes on.",
    "The running trip in the backup is left out.",
  ]);
  const same = { ...backup, activeTrip: running };
  assert.deepEqual(linesAbout(log({ activeTrip: running }), same), ["The running trip goes on."]);
  const camera = { ...backup, activeTrip: { ...running, trackingMode: "camera" } };
  assert.deepEqual(linesAbout(log(), camera), ["The backup also has a running trip. It goes on."]);
});

test("a backup in the other unit brings its unit along", () => {
  const backup = throughFile(
    createBackup(log({ trips: [trip({ from: 100, distance: 10 })], unit: "mi" })),
  );
  const { trips, activeTrip, unit } = restoreBackup(log({ activeTrip: running }), backup);
  assert.equal(unit, "mi");
  assert.deepEqual([trips[0].start.value, trips[0].distance], [100, 10], "not converted");
  assert.deepEqual([activeTrip.start.value, activeTrip.distance], [6213.71, 9.07], "converted");
});

test("a car whose trips are not in the backup keeps its last reading", () => {
  const now = log({
    trips: [
      trip({ id: "a", from: 45200, distance: 100 }),
      trip({ id: "b", from: 800, distance: 20, registrationNumber: "NEW-9" }),
    ],
    readings: { "OLD-1": { value: 100, timestamp: "2026-01-05T00:00:00.000Z", isCounted: false } },
  });
  const earlier = { trips: [trip({ from: 27000 })], unit: "mi" };
  const kept = { "CAR-3": { value: 9, timestamp: "2026-01-05T00:00:00.000Z", isCounted: false } };
  const restored = restoreBackup(
    now,
    throughFile(createBackup(log({ ...earlier, readings: kept }))),
  );
  const valueOf = (plate) => lastReadingOf(restored, plate)?.value;
  assert.equal(valueOf("CAR-1"), 27020, "the trips in the backup count");
  assert.deepEqual(["NEW-9", "OLD-1", "CAR-3"].map(valueOf), [509.52, 62.14, 9], "in miles");
});

test("an archive without trips keeps the current ones and brings the settings", () => {
  const empty = createBackup(log({ vehicles: ["CAR-1"], unit: "mi" }), {
    easylog_wake_lock: "false",
  });
  const backup = throughFile(empty);
  const now = log({ trips: [withPhoto(trip({ distance: 100 }), "photo")] });
  const { trips, unit } = restoreBackup(now, backup);
  assert.deepEqual([ids(trips), unit, trips[0].distance], [["trip-1"], "mi", 62.14]);
  assert.equal(trips[0].end.imageUrl, "photo");
  assert.deepEqual(backup.settings, { easylog_wake_lock: "false" });
  assert.deepEqual(describeRestore(now, { ...backup, timestamp: null }), [
    "In your logbook now: 1 trip.",
    "In the backup: no trips.",
    "Your current trips stay.",
    "The backup is in miles. The app switches to miles.",
    "The settings in the file replace yours, such as Bluetooth, home and work and calibration.",
  ]);
});
