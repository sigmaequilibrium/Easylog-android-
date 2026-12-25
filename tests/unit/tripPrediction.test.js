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

// Without an answer of the server, the rules on the device decide.
const suggest = (t, question, trips) => {
  useStorage();
  t.mock.method(globalThis, "fetch", async () => {
    throw new Error("no connection");
  });
  return predictTripTag({ startTime: "2026-02-10T10:00:00", ...question }, trips);
};

test("a word in a street name or in the notes does not decide the type of a trip", async (t) => {
  for (const question of [
    { endAddress: "Homebush Bay Drive, Sydney" },
    { endAddress: "Post Office Lane, Ryde" },
    { endAddress: "Park Street, Sydney" },
    { endAddress: "5 Beach Road, Bondi" },
    { endAddress: "Pitt Street, Sydney", notes: "home visit to patient" },
    { endAddress: "Pitt Street, Sydney", notes: "Quote for the gym" },
  ]) {
    const { predictedTripType, predictedReason } = await suggest(t, {
      startAddress: "George Street, Sydney",
      ...question,
    });
    assert.equal(predictedTripType, "work", JSON.stringify(question));
    assert.doesNotMatch(predictedReason, /Home|Office/, JSON.stringify(question));
  }
});

test("the name of a place still tells something about the trip", async (t) => {
  const type = async (question) => (await suggest(t, question)).predictedTripType;
  assert.equal(await type({ startAddress: "Home", endAddress: "Pitt St" }), "personal");
  assert.equal(await type({ startAddress: "Pitt St", endAddress: "Office" }), "work");
  assert.equal(await type({ endAddress: "Bondi Beach, Sydney" }), "personal");
  const evening = "2026-02-10T20:00:00";
  const bunnings = { endAddress: "Bunnings Warehouse, Alexandria", startTime: evening };
  assert.equal(await type(bunnings), "work");
});

test("a trip is no earlier trip to its own destination", async (t) => {
  const [address, saturday] = ["5 High St, Ryde", "2026-02-14T10:00:00"];
  const itself = { id: "a", endLocation: { address }, tripType: "work", clientName: "Smith" };
  const question = { id: "a", endAddress: address, startTime: saturday };
  const type = async (trips) => (await suggest(t, question, trips)).predictedTripType;
  assert.equal(await type([itself]), "personal");
  assert.equal(await type([itself, { ...itself, id: "b" }]), "work");
});

test("an earlier trip counts as the same destination only for the same house", async (t) => {
  const earlier = {
    endLocation: { address: "14 King Street, Newtown" },
    clientName: "Smith",
    tripType: "work",
  };
  const client = async (endAddress) =>
    (await suggest(t, { endAddress }, [earlier])).predictedClient;
  assert.equal(await client("14 King St, Newtown NSW"), "Smith");
  assert.equal(await client("14 King St, Rockdale"), "");
  assert.equal(await client("4 King St, Newtown"), "");
});
