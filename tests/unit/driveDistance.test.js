// The rule by which positions become kilometres. EasyLog has the same rule and the same drives.
import assert from "node:assert/strict";
import { test } from "node:test";
import { atEnd, countFix, NO_FIXES } from "../../src/services/driveDistance.js";
import { drive, positions, repeat, sharedDrives } from "../drive.js";

const START = { ...NO_FIXES, km: 0, counted: null };

/** Counts one position after another. The distance must never fall on the way. */
const count = (reports, from = START) =>
  reports.reduce((before, report) => {
    const { km, counted } = before;
    const after = report === "restart" ? { ...NO_FIXES, km, counted } : countFix(before, report);
    assert.ok(after.km >= km, `${after.km} after ${km}`);
    return after;
  }, from);

const metres = (fixes) => atEnd(count(fixes)).km * 1000;

const assertCounted = (counted, driven, name, percent = 2) => {
  const error = (counted / driven - 1) * 100;
  assert.ok(
    Math.abs(error) <= percent,
    `${name}: ${counted} of ${driven} metres, ${error} percent`,
  );
};

for (const { name, really, counted, reports } of sharedDrives()) {
  test(`a drive that EasyLog has to count the same: ${name}`, () => {
    const here = metres(reports);
    assert.ok(Math.abs(here - counted) < 0.06, `${here} metres here, ${counted} there`);
    assert.ok(Math.abs(counted - really) <= 0.03 * really + 5, `${counted} of ${really} metres`);
  });
}

const TOWN = [
  ...repeat(3, { metres: 300, kmh: 50, turn: 90 }, { metres: 500, kmh: 60 }, { wait: 25 }),
  ...repeat(2, { metres: 200, kmh: 40, turn: 90 }, { metres: 300, kmh: 40, turn: -90 }),
  { wait: 5 },
];

test("a phone that says a wrong speed records the same distance", () => {
  const seconds = drive(TOWN);
  const { driven } = seconds.at(-1);
  const wrong = {
    "always 0": () => 0,
    "in km/h": (speed) => speed * 3.6,
    "half too high": (speed) => speed * 1.5,
    "a third too low": (speed) => speed * 0.67,
  };
  for (const [name, speed] of Object.entries(wrong)) {
    for (const seed of [1, 2, 3]) {
      const fixes = positions(seconds, { drift: 4, jitter: 0.5, accuracy: 6, speed, seed });
      assertCounted(metres(fixes), driven, `${name}, seed ${seed}`, 3);
    }
  }
});

test("a phone that is never exact records the distance, too", () => {
  const seconds = drive([{ metres: 5000, kmh: 60 }, { wait: 5 }]);
  const { driven } = seconds.at(-1);
  for (const [accuracy, drift] of [
    [25, 10],
    [60, 20],
  ]) {
    for (const speed of [undefined, () => null]) {
      const fixes = positions(seconds, { drift, jitter: 2, accuracy, speed });
      assertCounted(metres(fixes), driven, `${accuracy} metres, ${speed}`, 4);
    }
  }
});

test("a driver who walks around the parked car adds almost nothing", () => {
  const seconds = Array.from({ length: 900 }, (_, second) => {
    const [angle, far] = [second / 15, 12 + 8 * Math.sin(second / 40)];
    return { north: far * Math.cos(angle), east: far * Math.sin(angle), speed: 1, driven: 0 };
  });
  for (const speed of [undefined, () => null]) {
    for (const seed of [1, 2, 3, 4, 5]) {
      const counted = metres(positions(seconds, { drift: 2, jitter: 0.5, seed, speed }));
      assert.ok(counted < 40, `${counted} metres, seed ${seed}`);
    }
  }
});

test("a phone that moves the car to the other side of the houses adds nothing", () => {
  const seconds = drive([{ metres: 3000, kmh: 50 }]);
  const fixes = positions(seconds, { drift: 1, jitter: 0.5 }).map((fix, second) =>
    second < 100 ? fix : { ...fix, longitude: fix.longitude + 0.002 },
  );
  assertCounted(metres(fixes), seconds.at(-1).driven, "185 metres to the side");
});

test("a position without an accuracy, or with a very rough one, changes nothing", () => {
  const fixes = positions(drive([{ metres: 1000, kmh: 50 }]));
  const before = count(fixes.slice(0, 40));
  for (const accuracy of [undefined, NaN, 0, 100.1, 2500]) {
    assert.equal(countFix(before, { ...fixes[60], accuracy }), before);
  }
});
