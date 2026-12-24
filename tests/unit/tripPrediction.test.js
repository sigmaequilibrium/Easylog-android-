import assert from "node:assert/strict";
import { test } from "node:test";
import { predictTripTag } from "../../src/services/tripPrediction.js";
import { useStorage } from "./storage.js";

test("only the 25 most recent trips are sent with a request for a trip tag", async (t) => {
  useStorage();
  let sent;
  t.mock.method(globalThis, "fetch", async (_address, { body }) => {
    sent = JSON.parse(body);
    return { ok: false };
  });
  const trips = Array.from({ length: 40 }, (_, index) => ({
    clientName: `Client ${index + 1}`,
    notes: `Visit ${index + 1}`,
    tripType: "work",
  }));
  await predictTripTag(
    { startAddress: "1 George St, Sydney", endAddress: "2 Church St, Parramatta" },
    trips,
  );
  assert.equal(sent.recentTrips.length, 25);
  assert.equal(sent.recentTrips[0].clientName, "Client 1");
  assert.equal(sent.recentTrips[24].clientName, "Client 25");
});
