import assert from "node:assert/strict";
import { test } from "node:test";
import { openLogbook } from "../../src/services/logbook.js";
import { SAMPLE_TRIPS } from "../../src/services/sampleTrips.js";
import { runningTrip, trip } from "../trip.js";
import { createStorage } from "./storage.js";

const ids = (trips) => trips.map(({ id }) => id);
const storedTrips = (storage) => ids(JSON.parse(storage.getItem("easylog_trips")));
const addTrip = (added) => (log) => ({ trips: [added, ...log.trips] });
const removeTrip = (id) => (log) => ({ trips: log.trips.filter((known) => known.id !== id) });
const setDistance = (distance) => (log) => ({
  activeTrip: log.activeTrip && { ...log.activeTrip, distance },
});
// A trip whose photos fill the storage. The base64 text of a photo has no particular meaning here.
const withPhoto = (letter, size, changes) => {
  const made = trip(changes);
  return { ...made, end: { ...made.end, imageUrl: letter.repeat(size) } };
};

test("opening the logbook writes nothing", () => {
  for (const values of [
    {},
    { easylog_trips: [trip()], easylog_vehicles: ["CAR-1"], easylog_unit: "mi" },
    { snaplog_trips: [trip()], easylog_trips: SAMPLE_TRIPS },
    { easylog_trips: "not JSON", easylog_active_trip: "{}", easylog_vehicles: "null" },
  ]) {
    const storage = createStorage(values);
    const before = [...storage.items];
    openLogbook(storage).refresh();
    assert.deepEqual([...storage.items], before);
  }
});

test("a change is stored, and the next start gives the same logbook", () => {
  const storage = createStorage({ easylog_vehicles: ["CAR-1"] });
  const logbook = openLogbook(storage);
  assert.equal(logbook.change(addTrip(trip({ notes: "Paint" }))), true);
  logbook.change(() => ({ activeTrip: runningTrip(), unit: "mi" }));
  const { trips, activeTrip, vehicles, unit } = openLogbook(storage).getState();
  assert.deepEqual([ids(trips), trips[0].notes], [["trip-1"], "Paint"]);
  assert.deepEqual([activeTrip.id, vehicles, unit], ["running", ["CAR-1"], "mi"]);
});

test("two windows keep each other's trips", () => {
  const storage = createStorage({ easylog_trips: [trip({ id: "first" })] });
  const [one, two] = [openLogbook(storage), openLogbook(storage)];
  two.change(addTrip(trip({ id: "added in two" })));
  one.change(addTrip(trip({ id: "added in one" })));
  assert.deepEqual(storedTrips(storage), ["added in one", "added in two", "first"]);
  two.refresh();
  assert.deepEqual(ids(two.getState().trips), ["added in one", "added in two", "first"]);
});

test("a trip that another window finished does not come back", () => {
  const storage = createStorage({ easylog_active_trip: runningTrip() });
  const [one, two] = [openLogbook(storage), openLogbook(storage)];
  one.change(() => ({ activeTrip: null, trips: [trip({ id: "running" })] }));
  two.change(setDistance(12));
  assert.equal(two.getState().activeTrip, null);
  // Even when its last position was on the way to the storage at that moment.
  storage.setItem("easylog_active_trip", JSON.stringify(runningTrip()));
  two.refresh();
  assert.equal(two.getState().activeTrip, null);
  assert.deepEqual(ids(two.getState().trips), ["running"]);
});

test("a new position of the running trip leaves the lists alone", () => {
  // An open form starts again when it gets another list of cars.
  const logbook = openLogbook(createStorage({ easylog_trips: [trip()] }));
  logbook.change(() => ({ activeTrip: runningTrip() }));
  const before = logbook.getState();
  logbook.change(setDistance(3));
  const after = logbook.getState();
  assert.equal(after.activeTrip.distance, 3);
  assert.equal(after.trips, before.trips);
  assert.equal(after.vehicles, before.vehicles);
  assert.equal(after.snapshots, before.snapshots);
});

test("the cars of all trips are in the list of cars", () => {
  const storage = createStorage({
    easylog_vehicles: ["VAN-2"],
    easylog_trips: [trip({ registrationNumber: "car-1" })],
  });
  const logbook = openLogbook(storage);
  assert.deepEqual(logbook.getState().vehicles, ["CAR-1", "VAN-2"]);
  logbook.change(removeTrip("trip-1"));
  assert.deepEqual(JSON.parse(storage.getItem("easylog_vehicles")), ["CAR-1", "VAN-2"]);
});

test("every change of the trips is kept as a snapshot, without photos", () => {
  const storage = createStorage({ easylog_unit: "mi" });
  const logbook = openLogbook(storage);
  for (let i = 1; i <= 8; i++) logbook.change(addTrip(withPhoto("a", 50, { id: `trip-${i}` })));
  const snapshots = JSON.parse(storage.getItem("easylog_backups"));
  assert.deepEqual(
    snapshots.map(({ tripCount }) => tripCount),
    [8, 7, 6, 5, 4, 3],
  );
  assert.equal(snapshots[0].unit, "mi");
  assert.equal(storage.getItem("easylog_backups").includes("a".repeat(50)), false);
  assert.equal(logbook.getState().trips[0].end.imageUrl.length, 50);
  logbook.change((log) => ({ trips: [...log.trips] }), { snapshot: "none" });
  assert.equal(logbook.getState().snapshots[0].id, snapshots[0].id, "nothing has changed");
});

test("the snapshots together do not fill the storage", () => {
  const storage = createStorage();
  const logbook = openLogbook(storage);
  const notes = "n".repeat(1000);
  const trips = Array.from({ length: 300 }, (_, i) => trip({ id: `trip-${i}`, notes }));
  for (let i = 1; i <= 6; i++) logbook.change(() => ({ trips: trips.slice(i) }));
  const { length } = storage.getItem("easylog_backups");
  assert.ok(length < 1400000, `they take ${length} characters`);
  assert.equal(logbook.getState().snapshots[0].tripCount, 294);
});

test("before the logbook is replaced it is kept as a snapshot", () => {
  const logbook = openLogbook(createStorage({ easylog_trips: [trip({ id: "mine" })] }));
  const replace = (id) => logbook.change(() => ({ trips: [trip({ id })] }), { snapshot: "before" });
  assert.equal(replace("from a file"), true);
  const { trips, snapshots } = logbook.getState();
  assert.deepEqual(ids(trips), ["from a file"]);
  assert.deepEqual(
    snapshots.map(({ data }) => ids(data)),
    [["mine"]],
  );
  replace("another file");
  assert.equal(logbook.getState().snapshots.length, 2);
});

test("nothing is replaced when there is no room for that snapshot", () => {
  const storage = createStorage({ easylog_trips: [trip({ id: "mine" })] }, 2500);
  const logbook = openLogbook(storage);
  const before = [...storage.items];
  const file = Array.from({ length: 3 }, (_, i) => trip({ id: `file-${i}` }));
  assert.equal(
    logbook.change(() => ({ trips: file }), { snapshot: "before" }),
    false,
  );
  assert.deepEqual([...storage.items], before);
  assert.deepEqual(ids(logbook.getState().trips), ["mine"]);
});

test("a full storage never loses a trip and never throws", () => {
  const storage = createStorage({}, 12000);
  const logbook = openLogbook(storage);
  const added = Array.from({ length: 30 }, (_, i) => `trip-${i}`);
  for (const id of added) logbook.change(addTrip(trip({ id })));
  assert.deepEqual(ids(logbook.getState().trips), added.toReversed());
  assert.equal(logbook.getState().saving, "full");
  // What is stored is an earlier state, not half of the last one.
  assert.deepEqual(storedTrips(storage), added.slice(0, storedTrips(storage).length).toReversed());
  // The user makes room: now everything is stored that is still wanted.
  const kept = added.slice(0, 5);
  logbook.change((log) => ({ trips: log.trips.filter(({ id }) => kept.includes(id)) }));
  assert.notEqual(logbook.getState().saving, "full");
  assert.deepEqual(storedTrips(storage), kept.toReversed());
});

test("what was not stored survives a change in another window", () => {
  const storage = createStorage({}, 9000);
  const [one, two] = [openLogbook(storage), openLogbook(storage)];
  let count = 0;
  while (one.getState().saving !== "full") one.change(addTrip(trip({ id: `one-${count++}` })));
  const notStored = `one-${count - 1}`;
  assert.equal(storedTrips(storage).includes(notStored), false);
  two.change((log) => ({ trips: log.trips.slice(-2), snapshots: [] }), { snapshot: "none" });
  one.refresh();
  assert.deepEqual(ids(one.getState().trips), [notStored, "one-1", "one-0"]);
  one.change(addTrip(trip({ id: "next" })));
  assert.deepEqual(storedTrips(storage), ["next", notStored, "one-1", "one-0"]);
});

test("older snapshots make room for a trip with its photo", () => {
  const storage = createStorage({}, 60000);
  const logbook = openLogbook(storage);
  for (let i = 0; i < 6; i++)
    logbook.change(addTrip(trip({ id: `trip-${i}`, notes: "n".repeat(900) })));
  assert.equal(logbook.getState().snapshots.length, 6);
  assert.equal(logbook.change(addTrip(withPhoto("a", 20000, { id: "with photo" }))), true);
  const { trips, snapshots } = openLogbook(storage).getState();
  assert.equal(trips[0].end.imageUrl.length, 20000);
  assert.ok(snapshots.length > 0 && snapshots.length < 6, `${snapshots.length} snapshots`);
  assert.equal(snapshots[0].tripCount, 7, "the newest one stays");
});

test("a new photo that does not fit is left out, the reading and older photos stay", () => {
  const storage = createStorage({}, 60000);
  const logbook = openLogbook(storage);
  logbook.change(addTrip(withPhoto("a", 40000, { id: "old" })));
  logbook.change(() => ({ activeTrip: { ...runningTrip(), distance: 0 } }));
  logbook.change((log) => ({
    activeTrip: null,
    trips: [withPhoto("b", 30000, { id: "running", from: 500 }), ...log.trips],
  }));
  for (const log of [logbook, openLogbook(storage)]) {
    const [newest, old] = log.getState().trips;
    assert.deepEqual([newest.id, newest.start.value, newest.end.value], ["running", 500, 520]);
    assert.equal(newest.end.imageUrl, undefined);
    assert.equal(old.end.imageUrl.length, 40000);
  }
  assert.equal(logbook.getState().saving, "photos");
  logbook.change(removeTrip("old"));
  assert.equal(logbook.getState().saving, "ok", "the user has made room");
});

test("a photo that another trip has too does not keep the new trip out", () => {
  // A trip that was missed gets the photo of the one that starts after it.
  const storage = createStorage({}, 60000);
  const logbook = openLogbook(storage);
  logbook.change(addTrip(withPhoto("a", 40000, { id: "missed" })));
  logbook.change(addTrip(withPhoto("a", 40000, { id: "next", from: 500 })));
  const [next, missed] = openLogbook(storage).getState().trips;
  assert.deepEqual([next.id, next.end.value, next.end.imageUrl], ["next", 520, undefined]);
  assert.equal(missed.end.imageUrl.length, 40000);
});

test("photos of an import that do not fit are reported", () => {
  const logbook = openLogbook(createStorage({}, 60000));
  const file = ["a", "b", "c"].map((letter) => withPhoto(letter, 30000, { id: letter }));
  assert.equal(
    logbook.change(() => ({ trips: file }), { snapshot: "before" }),
    true,
  );
  assert.deepEqual(ids(logbook.getState().trips), ["a", "b", "c"]);
  assert.equal(logbook.getState().saving, "photos");
});

test("the user is warned before the storage is full", () => {
  const logbook = openLogbook(createStorage({ easylog_vehicles: ["CAR-1"] }, 5200000));
  assert.equal(logbook.getState().saving, "ok");
  logbook.change(addTrip(withPhoto("a", 4300000)));
  assert.equal(logbook.getState().saving, "low");
});

test("the warning goes away when there is room again", () => {
  // Another app of the same site may use most of the storage.
  const storage = createStorage({ other_app: "x".repeat(20000) }, 24000);
  const logbook = openLogbook(storage);
  let count = 0;
  while (logbook.getState().saving !== "full") {
    logbook.change(addTrip(trip({ id: `trip-${count++}` })));
  }
  storage.removeItem("other_app");
  assert.equal(logbook.change(addTrip(trip({ id: "next" }))), true);
  assert.equal(storedTrips(storage).length, count + 1);
  assert.equal(logbook.getState().saving, "ok");
});

test("a new user sees samples until there is a car or a trip", () => {
  for (const own of [
    { vehicles: ["MYCAR1"] },
    { trips: [trip()] },
    { activeTrip: runningTrip() },
  ]) {
    const storage = createStorage();
    const logbook = openLogbook(storage);
    assert.equal(logbook.getState().ownData, false);
    logbook.change(() => ({ unit: "mi" }));
    assert.equal(logbook.getState().ownData, false, "a setting is no trip and no car");
    logbook.change(() => own);
    assert.equal(logbook.getState().ownData, true);
    logbook.change(() => ({ vehicles: [], trips: [], activeTrip: null }));
    logbook.change(() => ({ vehicles: [], trips: [], activeTrip: null }));
    assert.equal(openLogbook(storage).getState().ownData, true, "they do not come back");
  }
});

test("the samples saved by earlier versions are not part of the logbook", () => {
  const storage = createStorage({
    easylog_trips: [trip({ id: "mine", registrationNumber: "MYCAR1" }), ...SAMPLE_TRIPS],
    easylog_vehicles: ["ABC-123", "MYCAR1", "XYZ-999"],
    easylog_backups: [
      { id: "s", timestamp: "2026-01-01T00:00:00Z", tripCount: 2, data: SAMPLE_TRIPS },
    ],
  });
  const { trips, vehicles, snapshots, ownData } = openLogbook(storage).getState();
  assert.deepEqual([ids(trips), vehicles, snapshots, ownData], [["mine"], ["MYCAR1"], [], true]);

  // Someone who only looked around: the samples are on screen, but not in the log.
  const [first, second] = SAMPLE_TRIPS;
  const looked = createStorage({
    easylog_trips: [first, { ...second, verificationStatus: "verified", tripType: "personal" }],
    easylog_vehicles: ["ABC-123", "XYZ-999"],
  });
  const empty = openLogbook(looked).getState();
  assert.deepEqual([empty.trips, empty.vehicles, empty.ownData], [[], [], false]);
});

test("a car with the plate of a sample can be the user's own", () => {
  const storage = createStorage({ easylog_vehicles: ["ABC-123", "XYZ-999"] });
  openLogbook(storage).change((log) => ({ vehicles: [...log.vehicles, "ABC-123"] }));
  assert.deepEqual(openLogbook(storage).getState().vehicles, ["ABC-123"]);
});

test("a trip that was typed over a sample stays, without the places of the sample", () => {
  const typed = structuredClone(SAMPLE_TRIPS[1]);
  typed.start.value = 85000;
  typed.end.value = 85020;
  typed.notes = "Quote for a roof";
  const storage = createStorage({ easylog_trips: [SAMPLE_TRIPS[0], typed] });
  const logbook = openLogbook(storage);
  logbook.change(addTrip(trip({ id: "next" })));
  for (const log of [logbook, openLogbook(storage)]) {
    const [next, kept, ...others] = log.getState().trips;
    assert.deepEqual(
      [next.id, kept.notes, kept.end.value, others],
      ["next", "Quote for a roof", 85020, []],
    );
    assert.equal(JSON.stringify(kept).includes("Sydney Tech Park"), false);
    assert.equal(kept.routeCoordinates, undefined);
  }
});

test("a trip of the first versions of the app stays deleted", () => {
  const storage = createStorage({
    snaplog_trips: [trip({ id: "keep" }), trip({ id: "delete" })],
    snaplog_vehicles: ["OLD-1"],
    snaplog_unit: "mi",
  });
  const logbook = openLogbook(storage);
  assert.equal(logbook.getState().unit, "mi");
  logbook.change(removeTrip("delete"));
  const { trips, vehicles, unit } = openLogbook(storage).getState();
  assert.deepEqual([ids(trips), vehicles, unit], [["keep"], ["CAR-1", "OLD-1"], "mi"]);
  assert.equal(storage.getItem("snaplog_trips"), null);
});

test("what the first versions stored stays there while the storage is full", () => {
  const storage = createStorage({ snaplog_trips: [trip({ id: "old" })] }, 1300);
  const logbook = openLogbook(storage);
  logbook.change(addTrip(trip({ id: "new", notes: "n".repeat(2000) })));
  assert.equal(logbook.getState().saving, "full");
  assert.deepEqual(ids(openLogbook(storage).getState().trips), ["old"]);
  assert.deepEqual(ids(logbook.getState().trips), ["new", "old"]);
});

test("a running trip of the first versions of the app ends for good", () => {
  const storage = createStorage({ snaplog_active_trip: runningTrip() });
  const logbook = openLogbook(storage);
  assert.equal(logbook.getState().activeTrip.id, "running");
  logbook.change(() => ({ activeTrip: null }));
  assert.equal(openLogbook(storage).getState().activeTrip, null);
});

test("a trip that an earlier version saved too early is counted once", () => {
  const early = runningTrip({ distance: 12 });
  const done = trip({ id: "running", distance: 22 });
  // Newest first, as the app saved them.
  const finished = openLogbook(createStorage({ easylog_trips: [done, early] })).getState();
  assert.deepEqual(
    finished.trips.map(({ distance }) => distance),
    [22],
  );
  const stillRunning = openLogbook(
    createStorage({ easylog_trips: [early], easylog_active_trip: early }),
  ).getState();
  assert.deepEqual([stillRunning.trips, stillRunning.activeTrip.id], [[], "running"]);
});

test("unreadable data does not stop the app", () => {
  const snapshot = { id: "s", timestamp: "2026-01-01T00:00:00Z", tripCount: 1, data: [trip()] };
  const { trips, activeTrip, vehicles } = openLogbook(
    createStorage({
      easylog_trips: '[{"id":"cut o',
      easylog_active_trip: "{}",
      easylog_vehicles: "null",
      easylog_backups: [snapshot, null, { data: 5 }],
    }),
  ).getState();
  assert.deepEqual([ids(trips), activeTrip, vehicles], [["trip-1"], null, ["CAR-1"]]);
  const noTrips = [null, {}, { id: "a" }, { ...trip(), start: null }];
  assert.deepEqual(openLogbook(createStorage({ easylog_trips: noTrips })).getState().trips, []);
});

test("a trip with an odd field is still there after a change", () => {
  const odd = { ...trip({ id: "odd", distance: 12 }), distance: "12", routeCoordinates: [null] };
  const storage = createStorage({
    easylog_trips: [odd],
    easylog_active_trip: { ...runningTrip(), id: 7 },
  });
  const logbook = openLogbook(storage);
  logbook.change(addTrip(trip({ id: "new" })));
  assert.deepEqual(storedTrips(storage), ["new", "odd"]);
  const { trips, activeTrip } = openLogbook(storage).getState();
  assert.deepEqual([trips[1].distance, activeTrip.id], [12, "7"]);
});

test("an emptied logbook is not filled again from a snapshot", () => {
  const storage = createStorage({ easylog_trips: [trip()] });
  openLogbook(storage).change((log) => ({ trips: log.trips.map((t) => ({ ...t, notes: "x" })) }));
  openLogbook(storage).change(removeTrip("trip-1"));
  const { trips, snapshots } = openLogbook(storage).getState();
  assert.deepEqual([trips, snapshots.length], [[], 1]);
});
