import assert from "node:assert/strict";
import { test } from "node:test";
import { unresolvedPlaces, withAddress } from "../../src/services/addressRepair.js";
import { forgetFailedLookups, reverseGeocode } from "../../src/services/geocoding.js";
import { trip } from "../trip.js";

const place = (address, latitude = -33.8688, longitude = 151.2093) => ({
  latitude,
  longitude,
  address,
});

test("places without an address are found once, those of the newest trip first", () => {
  const home = place("-33.8688°, 151.2093°");
  const work = place("Tracking GPS route...", -33.8, 151.1);
  const trips = [
    trip({
      id: "old",
      hoursAgo: 50,
      startLocation: place(undefined, -33.7, 151),
      endLocation: home,
    }),
    trip({ id: "new", hoursAgo: 2, startLocation: work, endLocation: { ...home } }),
    trip({ id: "nowhere", startLocation: place("Acquiring GPS location...", 0, 0) }),
    trip({ id: "known" }),
  ];
  assert.deepEqual(
    unresolvedPlaces(trips).map(({ latitude }) => latitude),
    [-33.8, -33.8688, -33.7],
  );
});

test("every text that the app writes instead of an address is replaced", () => {
  for (const text of [
    undefined,
    "",
    "-33.8688°, 151.2093°",
    "Tracking GPS route...",
    "Resolving start address...",
    "Acquiring GPS location...",
    "Current Location (Pending GPS lock)",
    "Current Location",
  ]) {
    const [repaired] = withAddress([trip({ endLocation: place(text) })], place(text), "1 Pitt St");
    assert.equal(repaired.endLocation.address, "1 Pitt St", text);
    assert.equal(repaired.end.location.address, "1 Pitt St", text);
  }
});

test("only the missing addresses of this place change", () => {
  const typed = "Relocating Services, pending 5 Pitt St";
  const missing = place("Resolving start address...");
  const trips = [
    trip({
      id: "a",
      startLocation: missing,
      notes: "typed meanwhile",
      verificationStatus: "verified",
    }),
    trip({ id: "b", startLocation: place(typed), endLocation: place("", -33.8, 151.1) }),
    trip({ id: "c" }),
  ];
  const repaired = withAddress(trips, missing, "1 George St");
  assert.equal(repaired[0].startLocation.address, "1 George St");
  assert.deepEqual(
    { ...repaired[0], start: trips[0].start, startLocation: trips[0].startLocation, end: null },
    { ...trips[0], end: null },
  );
  assert.equal(repaired[1], trips[1]);
  assert.equal(repaired[2], trips[2]);
});

test("a failed lookup is asked again after a minute, and at once with a new connection", async (t) => {
  t.mock.timers.enable({ apis: ["Date"] });
  let answers = false;
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    if (!answers) throw new TypeError("Failed to fetch");
    return Response.json({ address: "1 George St, Sydney" });
  });
  const lookUp = () => reverseGeocode(-33.8688, 151.2093);
  assert.equal(await lookUp(), "-33.8688°, 151.2093°");
  const calls = fetch.mock.callCount();
  await lookUp();
  assert.equal(fetch.mock.callCount(), calls, "not asked again right away");
  t.mock.timers.tick(60000);
  assert.equal(await lookUp(), "-33.8688°, 151.2093°");
  assert.equal(fetch.mock.callCount(), 2 * calls);
  answers = true;
  assert.equal(await lookUp(), "-33.8688°, 151.2093°");
  forgetFailedLookups();
  assert.equal(await lookUp(), "1 George St, Sydney");
});
