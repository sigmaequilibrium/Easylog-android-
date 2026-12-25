import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { addFix } from "../../src/services/distance.js";
import {
  completedTrip,
  isFalseStart,
  isNextDrive,
  resumeTrip,
  stopTrip,
  takeOverCarTrip,
  withHomeType,
  withLatePlace,
  withoutLiveFields,
} from "../../src/services/liveTrip.js";
import { drive, placeAt, positions } from "../drive.js";
import { now, runningTrip } from "../trip.js";
import { useStorage } from "./storage.js";

const time = now.getTime();
const fixAt = (metres, seconds = 0) => ({
  ...placeAt(metres, 0),
  accuracy: 5,
  time: time + seconds * 1000,
});
const running = (changes) => runningTrip({ hoursAgo: 1, from: 50010, distance: 12.34, ...changes });
const home = { ...placeAt(0, 0), address: "1 Home Street", radiusMeters: 250 };
const useHome = () => {
  // The app only looks for the settings in a browser.
  globalThis.window = globalThis;
  useStorage({ easylog_home_work_config: { home } });
};

beforeEach(() => useStorage());

test("a stopped trip is saved with the time and the place of its end", () => {
  const stopped = stopTrip(running(), fixAt(5000), "km", { time });
  const later = { ...stopped, distance: 14 };
  const saved = completedTrip(later);
  assert.equal(saved.status, "completed");
  assert.deepEqual([saved.distance, saved.end.value], [12.3, 50022]);
  assert.equal(saved.end.timestamp, now.toISOString());
  const { latitude, longitude } = placeAt(5000, 0);
  assert.deepEqual(
    [saved.endLocation.latitude, saved.endLocation.longitude],
    [latitude, longitude],
  );
  assert.equal(saved.endLocation.address, `${latitude.toFixed(4)}°, ${longitude.toFixed(4)}°`);
  assert.deepEqual(saved.end.location, saved.endLocation);
  assert.deepEqual(saved.startLocation, running().startLocation);
});

test("the last metres up to the end of the drive count, in the unit of the logbook", () => {
  const fixes = positions(drive([{ metres: 2060, kmh: 60 }]), { from: time - 200000 });
  const atStart = running({ distance: 0, startLocation: { ...placeAt(0, 0), accuracy: 5 } });
  const endIn = (unit) => {
    // The last position comes 8 seconds after the one before it.
    const trip = fixes.slice(0, -8).reduce((before, fix) => addFix(before, fix, unit), atStart);
    const { stop, ...stopped } = stopTrip(trip, fixes.at(-1), unit, { time });
    assert.deepEqual(stopped, trip);
    return [Math.round(trip.distance * 10) / 10, stop.distance];
  };
  assert.deepEqual(
    [endIn("km"), endIn("mi")],
    [
      [2, 2.1],
      [1.2, 1.3],
    ],
  );
});

test("a trip can only stop once, and goes on where it was", () => {
  const stopped = stopTrip(running(), fixAt(0), "km", { time });
  assert.equal(stopTrip(stopped, fixAt(900, 60), "km", { time: time + 60000 }), stopped);
  assert.deepEqual(resumeTrip(stopped), running());
});

test("without a position the last known place is the end, and without one there is none", () => {
  const trip = addFix(running(), fixAt(700, -600), "km");
  const { stop } = stopTrip(trip, null, "km", { time });
  assert.equal(stop.location.latitude, placeAt(700, 0).latitude);
  assert.equal(stop.location.timestamp, new Date(time - 600000).toISOString());
  const { endLocation, end } = completedTrip(stopTrip(running(), null, "km", { time }));
  assert.deepEqual([endLocation, end.location], [undefined, undefined]);
});

test("a position that comes shortly after the end is the end when nobody knew it better", () => {
  const old = fixAt(700, -600);
  const stopped = stopTrip(running(), old, "km", { time, byCar: true });
  const { stop } = withLatePlace({ ...stopped, distance: 13 }, fixAt(1400, 8), "km");
  assert.deepEqual([stop.distance, stop.timestamp, stop.byCar], [13, now.toISOString(), true]);
  assert.equal(stop.location.latitude, placeAt(1400, 0).latitude);
  // Hours later the phone is somewhere else.
  assert.equal(withLatePlace(stopped, fixAt(1400, 7200), "km"), stopped);
  const known = stopTrip(running(), fixAt(700, -2), "km", { time });
  assert.equal(withLatePlace(known, fixAt(1400, 8), "km"), known);
  const trip = running();
  assert.equal(withLatePlace(trip, fixAt(1400, 8), "km"), trip);
});

test("a moment with the ignition on is no trip", () => {
  const after = (seconds, changes) =>
    isFalseStart(
      stopTrip(running({ hoursAgo: 0, distance: 0, ...changes }), null, "km", {
        time: time + seconds * 1000,
      }),
    );
  const triggerSource = "bluetooth";
  assert.equal(after(5, { triggerSource }), true);
  assert.equal(after(70, { triggerSource }), false);
  assert.equal(after(50, { triggerSource, distance: 0.3 }), false);
  assert.equal(after(5), false, "the driver has started it by hand");
});

test("the same car goes on after a short stop, another car begins a new drive", () => {
  const stopped = stopTrip(running(), null, "km", { time, byCar: true });
  const isNext = (car, seconds) => isNextDrive(stopped, car, time + seconds * 1000);
  assert.deepEqual([isNext("CAR-1", 59), isNext("CAR-1", 61)], [false, true]);
  assert.deepEqual([isNext(undefined, 59), isNext(undefined, 61)], [false, true]);
  assert.equal(isNext("CAR-2", 1), true);
});

test("the home rule decides the type, unless the driver has", () => {
  useHome();
  const startLocation = { ...placeAt(9000, 0), address: "9 Far Street" };
  const ends = stopTrip(running({ tripType: "work", startLocation }), fixAt(20), "km", { time });
  const byRule = completedTrip(ends);
  assert.deepEqual([byRule.tripType, byRule.notes], ["personal", "Personal: Returning to Home"]);
  const chosen = completedTrip({ ...ends, tripTypeChosen: true });
  assert.deepEqual([chosen.tripType, chosen.notes], ["work", ""]);
  assert.equal(completedTrip({ ...ends, notes: "Dentist" }).notes, "Dentist");
});

test("only a trip that the car has started at home becomes private at once", () => {
  useHome();
  const atHome = running({ tripType: "work", startLocation: { ...placeAt(20, 0), address: "" } });
  assert.equal(withHomeType(atHome), atHome);
  const byCar = { ...atHome, triggerSource: "bluetooth" };
  assert.equal(withHomeType(byCar).tripType, "personal");
  const chosen = { ...byCar, tripTypeChosen: true };
  assert.equal(withHomeType(chosen), chosen);
});

test("what the driver enters goes to the trip that the car has started", () => {
  const car = {
    ...addFix(running({ distance: 0.4, triggerSource: "bluetooth" }), fixAt(400), "km"),
    startLocation: { ...placeAt(0, 0), accuracy: 5, address: "5 Test Street" },
  };
  const entered = {
    ...runningTrip({ id: "form", hoursAgo: 0, from: 50020, distance: 0 }),
    clientName: "Smith & Co",
    tripTypeChosen: true,
    startLocation: { latitude: 0, longitude: 0, address: "Acquiring GPS location..." },
  };
  const trip = takeOverCarTrip(car, entered);
  assert.deepEqual(
    [trip.id, trip.distance, trip.drive, trip.triggerSource, trip.start.timestamp],
    [car.id, 0.4, car.drive, "bluetooth", car.start.timestamp],
  );
  assert.deepEqual(
    [trip.start.value, trip.clientName, trip.tripTypeChosen],
    [50020, "Smith & Co", true],
  );
  assert.deepEqual(trip.startLocation, car.startLocation);
  const typed = { ...entered.startLocation, address: "The depot" };
  const named = takeOverCarTrip(car, { ...entered, startLocation: typed });
  assert.deepEqual(named.startLocation, { ...car.startLocation, address: "The depot" });
});

test("nothing that only a running trip has gets into the logbook", () => {
  const placeholder = { latitude: 0, longitude: 0, address: "Acquiring GPS location..." };
  const begun = running({ tripTypeChosen: true, startLocation: placeholder });
  const trip = addFix(begun, fixAt(0), "km");
  assert.ok(trip.drive);
  const saved = withoutLiveFields(completedTrip(stopTrip(trip, null, "km", { time })));
  const live = ["drive", "stop", "tripTypeChosen"];
  const names = Object.keys(saved).filter((name) => live.includes(name));
  assert.deepEqual(names, []);
  assert.equal(saved.startLocation, undefined, "the placeholder is saved as an address");
});
