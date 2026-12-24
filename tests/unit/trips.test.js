import assert from "node:assert/strict";
import { test } from "node:test";
import { readTrip, tidyTrips } from "../../src/services/trips.js";
import { trip } from "../trip.js";

// The trip as it comes out of the storage or a file, where NaN and undefined do not exist.
const stored = (changes) => JSON.parse(JSON.stringify(trip(changes)));

test("a good trip stays as it is", () => {
  const good = stored();
  assert.equal(readTrip(good), good);
});

test("a trip with an odd field is put right and not left out", () => {
  const place = { latitude: "-33.8", longitude: "151.2", address: 5 };
  const read = readTrip({
    ...stored(),
    id: 17,
    distance: "20.4",
    notes: 42,
    clientName: { name: "Smith" },
    startLocation: place,
    routeCoordinates: [[-33.8, 151.2], null, [-33.9, 151.3], ["x", "y"]],
  });
  assert.deepEqual(
    [read.id, read.distance, read.notes, read.clientName],
    ["17", 20.4, "42", undefined],
  );
  assert.deepEqual(read.startLocation, { latitude: -33.8, longitude: 151.2, address: "5" });
  assert.deepEqual(read.routeCoordinates, [
    [-33.8, 151.2],
    [-33.9, 151.3],
  ]);
  // What was fine is still there.
  assert.deepEqual([read.start.value, read.end.value], [10000, 10020]);
  assert.equal(read.endLocation.address, "2 Church St, Parramatta");
  assert.equal(read.registrationNumber, "CAR-1");
});

test("an odd reading is worked out from the other one and the distance", () => {
  const { start, end } = stored({ distance: 20.4 });
  const read = (changes) => {
    const made = readTrip({ ...stored({ distance: 20.4 }), ...changes });
    return [made.start.value, made.start.timestamp, made.end?.value, made.end?.timestamp];
  };
  const asSaved = [10000, start.timestamp, 10020, end.timestamp];
  assert.deepEqual(read({ start: { ...start, value: "10000" } }), asSaved);
  assert.deepEqual(read({ start: { ...start, value: null } }), asSaved);
  assert.deepEqual(read({ end: { ...end, value: null } }), asSaved);
  assert.deepEqual(read({ end: { ...end, timestamp: Date.parse(end.timestamp) } }), asSaved);
  assert.deepEqual(read({ end: { value: 10020 } }), [
    10000,
    start.timestamp,
    10020,
    start.timestamp,
  ]);
  assert.deepEqual(read({ start: { value: 10000 } }), [10000, end.timestamp, 10020, end.timestamp]);
  assert.deepEqual(read({ end: {} }), [10000, start.timestamp, undefined, undefined]);
});

test("a trip without an id gets the same one every time", () => {
  const { id, ...nameless } = stored();
  assert.equal(readTrip(nameless).id, readTrip({ ...nameless }).id);
  assert.notEqual(
    readTrip(nameless).id,
    readTrip({ ...nameless, start: stored({ from: 5 }).start }).id,
  );
});

test("what is no trip is left out", () => {
  const { start, end } = stored();
  for (const entry of [
    null,
    5,
    "trip",
    [],
    {},
    { name: "x" },
    { start: {}, end: {} },
    { start: { dateTime: start.timestamp }, end: { dateTime: end.timestamp } },
    { id: "a", start: { value: 5 } },
    { id: "a", start: { timestamp: start.timestamp } },
  ]) {
    assert.equal(readTrip(entry), null, JSON.stringify(entry));
  }
  assert.deepEqual(tidyTrips([null, stored(), { name: "x" }]), [stored()]);
});
