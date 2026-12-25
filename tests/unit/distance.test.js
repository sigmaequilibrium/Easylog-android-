import assert from "node:assert/strict";
import { test } from "node:test";
import { addFix, distanceAt, isExactPlace, lastFixOf } from "../../src/services/distance.js";
import { drive, placeAt, positions, repeat } from "../drive.js";
import { convertTrip } from "../../src/utils/units.js";
import { now, runningTrip } from "../trip.js";

const from = now.getTime();

const startOfDrive = (changes) => ({
  ...placeAt(0, 0),
  accuracy: 5,
  timestamp: now.toISOString(),
  address: "1 George St, Sydney",
  ...changes,
});

const newTrip = (startLocation = startOfDrive()) =>
  runningTrip({ hoursAgo: 0, distance: 0, startLocation });

const record = (fixes, trip = newTrip(), unit = "km") =>
  fixes.reduce((recorded, fix) => addFix(recorded, fix, unit), trip);

const assertRecorded = (trip, seconds, name, percent = 2) => {
  const driven = seconds.at(-1).driven / 1000;
  const error = (trip.distance / driven - 1) * 100;
  assert.ok(
    Math.abs(error) < percent,
    `${name}: ${trip.distance} of ${driven} km, ${error} percent`,
  );
};

const DRIVES = {
  "a walking pace": [{ metres: 3000, kmh: 7 }],
  "20 km/h": [{ metres: 3000, kmh: 20 }],
  "50 km/h": [{ metres: 3000, kmh: 50 }],
  "80 km/h": [{ metres: 5000, kmh: 80 }],
  "110 km/h": [{ metres: 10000, kmh: 110 }],
  "130 km/h": [{ metres: 10000, kmh: 130 }],
  "traffic lights": repeat(6, { metres: 800, kmh: 60 }, { wait: 40 }),
  "a traffic jam": repeat(20, { metres: 100, kmh: 15 }, { wait: 20 }),
  "city blocks": repeat(8, { metres: 250, kmh: 50, turn: 90 }, { metres: 250, kmh: 50, turn: -90 }),
  "city, highway and back streets": [
    ...repeat(3, { metres: 300, kmh: 50, turn: 90 }, { metres: 500, kmh: 60 }, { wait: 25 }),
    { metres: 8000, kmh: 100, turn: -90 },
    ...repeat(3, { metres: 200, kmh: 40, turn: 90 }, { metres: 300, kmh: 40, turn: -90 }),
  ],
};

const NOISES = {
  "exact positions": {},
  "a good receiver": { drift: 4, jitter: 0.5, accuracy: 6 },
  "jumping positions": { drift: 2, jitter: 2, accuracy: 5 },
};

const WINDING_ROADS = {
  "hairpins every 150 metres": repeat(
    10,
    { metres: 150, kmh: 40, turn: 180 },
    { metres: 150, kmh: 40, turn: -180 },
  ),
  "a corner every 100 metres": repeat(
    15,
    { metres: 100, kmh: 50, turn: 90 },
    { metres: 100, kmh: 50, turn: -90 },
  ),
};

for (const [name, legs] of Object.entries(DRIVES)) {
  test(`the distance of a drive is right within 2 percent: ${name}`, () => {
    const seconds = drive(legs);
    for (const [noise, options] of Object.entries(NOISES)) {
      for (const seed of [1, 2, 3]) {
        const trip = record(positions(seconds, { ...options, from, seed }));
        assertRecorded(trip, seconds, `${noise}, seed ${seed}`);
      }
    }
  });
}

test("a winding road is not cut short, also when the positions are rough", () => {
  const noises = {
    ...NOISES,
    "a phone in a pocket": { drift: 8, jitter: 1, accuracy: 12 },
    "a phone between high houses": { drift: 15, jitter: 2, accuracy: 25 },
  };
  for (const [name, legs] of Object.entries(WINDING_ROADS)) {
    const seconds = drive(legs);
    for (const [noise, options] of Object.entries(noises)) {
      for (const seed of [1, 2, 3]) {
        const trip = record(positions(seconds, { ...options, from, seed }));
        assertRecorded(trip, seconds, `${name}, ${noise}, seed ${seed}`, 3);
      }
    }
  }
});

test("a speed that is late or too high does not make a winding road longer", () => {
  for (const [name, legs] of Object.entries(WINDING_ROADS)) {
    const seconds = drive(legs);
    const fixes = positions(seconds, { ...NOISES["a good receiver"], from });
    const late = fixes.map((fix, i) => ({ ...fix, speed: fixes[Math.max(0, i - 2)].speed }));
    const tooHigh = fixes.map((fix) => ({ ...fix, speed: fix.speed * 1.5 }));
    assertRecorded(record(late), seconds, `${name}, 2 seconds late`, 3);
    assertRecorded(record(tooHigh), seconds, `${name}, half as much again`, 3);
  }
});

test("a drive of only one kilometre is right within 2 percent when it has ended", () => {
  const short = {
    "in one go": [{ metres: 1000, kmh: 50 }],
    "with lights": repeat(4, { metres: 250, kmh: 50 }, { wait: 20 }),
    slowly: [{ metres: 1000, kmh: 15 }],
  };
  for (const [name, legs] of Object.entries(short)) {
    const seconds = drive([...legs, { wait: 10 }]);
    for (const [noise, options] of Object.entries(NOISES)) {
      for (const seed of [1, 2, 3]) {
        const fixes = positions(seconds, { ...options, from, seed });
        const distance = distanceAt(record(fixes), fixes.at(-1), "km");
        assertRecorded({ distance }, seconds, `${name}, ${noise}, seed ${seed}`);
      }
    }
  }
});

test("the way to the last position counts when the phone has slept until the end", () => {
  const seconds = drive([{ metres: 5000, kmh: 80 }]);
  const fixes = positions(seconds, { from });
  const end = fixes.at(-1);
  for (const unit of ["km", "mi"]) {
    const asleep = record(fixes.slice(0, 60), newTrip(), unit);
    const before = asleep.distance;
    const distance = distanceAt(asleep, end, unit) * (unit === "mi" ? 1.609344 : 1);
    assertRecorded({ distance }, seconds, unit);
    // The app may have taken it in already. One position alone can be wrong, so it waits.
    const awake = addFix(asleep, end, unit);
    assert.equal(awake.distance, before);
    assert.equal(distanceAt(awake, end, unit), distanceAt(asleep, end, unit));
    assert.equal(distanceAt(awake, undefined, unit), distanceAt(asleep, end, unit));
  }
});

test("a last position that jumps away adds nothing", () => {
  const fixes = positions(drive([{ metres: 1000, kmh: 50 }, { wait: 5 }]), { from });
  const trip = record(fixes);
  const { time } = fixes.at(-1);
  const away = { ...placeAt(4000, 900), accuracy: 5, speed: 0, time: time + 1000 };
  assert.equal(distanceAt(trip, away, "km"), distanceAt(trip, undefined, "km"));
  assert.equal(distanceAt(trip, { ...away, accuracy: 900 }, "km"), trip.distance);
  assert.equal(distanceAt(newTrip(), undefined, "km"), 0, "never had a position");
});

test("the last position of a trip is where the car was last", () => {
  assert.equal(lastFixOf(newTrip()), undefined);
  const fixes = positions(drive([{ metres: 300, kmh: 40 }]), { from });
  const { latitude, longitude, time } = lastFixOf(record(fixes));
  const { latitude: lastLatitude, longitude: lastLongitude, time: lastTime } = fixes.at(-1);
  assert.deepEqual([latitude, longitude, time], [lastLatitude, lastLongitude, lastTime]);
});

test("closing the app after every position changes nothing", () => {
  const seconds = drive(DRIVES["city, highway and back streets"]);
  for (const speed of [undefined, () => null]) {
    const fixes = positions(seconds, { ...NOISES["a good receiver"], from, speed });
    const reopened = fixes.reduce(
      (trip, fix) => JSON.parse(JSON.stringify(addFix(trip, fix, "km"))),
      newTrip(),
    );
    assert.deepEqual(reopened, JSON.parse(JSON.stringify(record(fixes))));
  }
});

test("switching the unit on the way changes nothing", () => {
  const seconds = drive(DRIVES["80 km/h"]);
  const fixes = positions(seconds, { from });
  const half = record(fixes.slice(0, 120));
  const { distance } = record(fixes.slice(120), convertTrip(half, "km", "mi"), "mi");
  assertRecorded({ distance: distance * 1.609344 }, seconds, "km, then miles");
});

test("a phone that does not know its speed records the same distance", () => {
  const seconds = drive(DRIVES["city, highway and back streets"]);
  for (const speed of [null, undefined, NaN, 0, -1]) {
    const fixes = positions(seconds, { ...NOISES["a good receiver"], from, speed: () => speed });
    assertRecorded(record(fixes), seconds, `speed ${speed}`);
  }
});

test("a phone that reports its position only now and then records the same distance", () => {
  const seconds = drive(DRIVES["traffic lights"]);
  for (const every of [2, 5, 8]) {
    const fixes = positions(seconds, { ...NOISES["a good receiver"], from });
    const some = fixes.filter((fix, second) => second % every === 0);
    assertRecorded(record(some), seconds, `every ${every} seconds`);
  }
});

test("a parked car drives nowhere, however long it stands and whatever the noise", () => {
  const parked = drive([{ wait: 1800 }]);
  const noises = [
    { drift: 3, jitter: 1, accuracy: 5 },
    { drift: 6, jitter: 1, accuracy: 12 },
    { drift: 10, jitter: 1, accuracy: 15 },
    { drift: 15, jitter: 2, accuracy: 40 },
    { jitter: 3, accuracy: 5 },
    { jitter: 6, accuracy: 10 },
  ];
  for (const noise of noises) {
    for (const speed of [undefined, () => null, () => 0]) {
      for (const seed of [1, 2, 3, 4, 5]) {
        const { distance } = record(positions(parked, { ...noise, from, seed, speed }));
        assert.equal(distance, 0, `${JSON.stringify(noise)}, ${speed}, seed ${seed}`);
      }
    }
  }
});

test("half an hour at the customer adds nothing to the way there and back", () => {
  const seconds = drive([{ metres: 3000, kmh: 60 }, { wait: 1800 }, { metres: 3000, kmh: 60 }]);
  for (const seed of [1, 2, 3]) {
    const fixes = positions(seconds, { drift: 6, jitter: 1, accuracy: 12, from, seed });
    assertRecorded(record(fixes), seconds, `seed ${seed}`);
  }
});

test("a trip goes on from the same place after the app was closed", () => {
  const seconds = drive([{ metres: 5000, kmh: 60 }]);
  const fixes = positions(seconds, { ...NOISES["a good receiver"], from });
  let trip = newTrip();
  fixes.forEach((fix, second) => {
    // Closed for 40 seconds every 100 seconds, about 670 metres of the road
    if (second % 100 >= 60) return;
    if (second % 100 === 0) trip = JSON.parse(JSON.stringify(trip));
    trip = addFix(trip, fix, "km");
  });
  assertRecorded(trip, seconds, "closed three times");
});

test("the way through a tunnel counts, also when the car stands at its end", () => {
  const seconds = drive([{ metres: 1000, kmh: 60 }, { metres: 2000, kmh: 80 }, { wait: 60 }]);
  for (const speed of [undefined, () => null]) {
    const fixes = positions(seconds, { ...NOISES["a good receiver"], from, speed });
    const outside = fixes.filter((fix, i) => seconds[i].driven < 1000 || seconds[i].driven > 2990);
    assertRecorded(record(outside), seconds, "tunnel");
  }
});

test("a position that comes twice, as in a second window, counts once", () => {
  const seconds = drive(DRIVES["50 km/h"]);
  const fixes = positions(seconds, { ...NOISES["a good receiver"], from });
  const once = record(fixes);
  assert.deepEqual(record(fixes.flatMap((fix) => [fix, { ...fix }])), once);
  assertRecorded(once, seconds, "once");
});

test("distances are counted in the unit of the logbook", () => {
  const fixes = positions(drive(DRIVES["80 km/h"]), { from });
  const km = record(fixes).distance;
  const miles = record(fixes, newTrip(), "mi").distance;
  assert.ok(Math.abs(km / miles - 1.609344) < 0.001, `${km} km, ${miles} mi`);
});

test("rough positions count nowhere, and nothing is lost by leaving them out", () => {
  const seconds = drive(DRIVES["50 km/h"]);
  const fixes = positions(seconds, { from }).flatMap((fix, second) =>
    second % 5 === 0 ? [{ ...fix, ...placeAt(4000, second * 10), accuracy: 1500 }, fix] : [fix],
  );
  assertRecorded(record(fixes), seconds, "every fifth position from the network");
});

test("a trip that starts with a rough position begins at the first exact one", () => {
  const seconds = drive(DRIVES["80 km/h"]);
  const [first, ...others] = positions(seconds, { from: from + 4000 });
  const rough = startOfDrive({ ...placeAt(90000, 80000), accuracy: 2500 });
  const nowhere = startOfDrive({ latitude: 0, longitude: 0, address: "Acquiring GPS location..." });
  for (const start of [rough, nowhere, undefined]) {
    const waiting = { ...newTrip(), startLocation: start };
    waiting.start = { ...waiting.start, location: start };
    assert.equal(addFix(waiting, { ...first, accuracy: 900 }, "km"), waiting);
    const begun = addFix(waiting, first, "km");
    const { latitude, longitude, accuracy } = first;
    assert.deepEqual(begun.startLocation, {
      latitude,
      longitude,
      accuracy,
      timestamp: new Date(from + 4000).toISOString(),
      address: "Resolving start address...",
    });
    assert.deepEqual(begun.start.location, begun.startLocation);
    assert.equal(begun.start.timestamp, waiting.start.timestamp);
    assertRecorded(record(others, begun), seconds, "rough start");
  }
});

test("an address that the driver typed stays when the position is found", () => {
  const typed = startOfDrive({ latitude: 0, longitude: 0, address: "Depot, 7 Pitt St" });
  const [fix] = positions(drive([{ wait: 1 }]), { from });
  const { startLocation } = addFix(newTrip(typed), fix, "km");
  assert.equal(startLocation.address, "Depot, 7 Pitt St");
  assert.equal(startLocation.latitude, fix.latitude);
});

test("the way begins at the better position when the first one was 80 metres off", () => {
  const seconds = drive([{ wait: 20 }, ...DRIVES["20 km/h"]]);
  const start = startOfDrive({ ...placeAt(-50, 50), accuracy: 80 });
  const trip = record(positions(seconds, { from }), newTrip(start));
  assertRecorded(trip, seconds, "start 70 metres away");
  assert.deepEqual(trip.startLocation, start);
});

test("a running trip of an earlier version keeps its distance and goes on from here", () => {
  const old = { ...newTrip(), distance: 12.3 };
  const seconds = drive([{ metres: 1000, kmh: 60 }]);
  const far = positions(seconds, { from }).map((fix) => ({ ...fix, latitude: fix.latitude - 1 }));
  assert.equal(addFix(old, far[0], "km").distance, 12.3);
  const { distance } = record(far, old);
  assert.ok(Math.abs(distance - 13.3) < 0.03, `${distance}`);
});

test("the trip stays the same object as long as nothing changes", () => {
  const trip = newTrip();
  const [fix] = positions(drive([{ wait: 1 }]), { from });
  assert.equal(addFix(trip, fix, "km"), trip);
  assert.equal(addFix(trip, { ...fix, accuracy: 101 }, "km"), trip);
  assert.equal(addFix(trip, { ...fix, latitude: 0, longitude: 0 }, "km"), trip);
  const seconds = drive([{ metres: 500, kmh: 50 }, { wait: 10 }]);
  const fixes = positions(seconds, { from });
  const parked = record(fixes);
  assert.equal(addFix(parked, { ...fixes.at(-1), time: from + 90000 }, "km"), parked);
});

test("a place is exact up to 100 metres, or when nothing is said about it", () => {
  assert.equal(isExactPlace(startOfDrive({ accuracy: 100 })), true);
  assert.equal(isExactPlace(startOfDrive({ accuracy: undefined })), true);
  assert.equal(isExactPlace(startOfDrive({ accuracy: 101 })), false);
  assert.equal(isExactPlace(startOfDrive({ latitude: 0, longitude: 0 })), false);
  assert.equal(isExactPlace(undefined), false);
});
