import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { coordinateText, isCoordinates, reverseGeocode } from "../../src/services/geocoding.js";

// Every test asks for places of its own, as answers are kept.
let latitude = -30;
beforeEach(() => (latitude -= 1));

// Answers the requests to the three address services, or fails for those that are left out.
const mockServices = (t, answers) => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, { signal } = {}) => {
    requests.push(String(url));
    const service = ["nominatim", "bigdatacloud"].find((name) => url.includes(name)) ?? "own";
    const answer = answers[service];
    if (answer === undefined) throw new Error("no connection");
    return typeof answer === "function" ? answer(signal) : Response.json(answer);
  });
  return requests;
};

test("the states of Australia get their short names, others keep theirs", async (t) => {
  const names = {
    "New South Wales": "NSW",
    Victoria: "VIC",
    Queensland: "QLD",
    "Western Australia": "WA",
    "South Australia": "SA",
    Tasmania: "TAS",
    "Australian Capital Territory": "ACT",
    "Northern Territory": "NT",
    Bavaria: "Bavaria",
  };
  for (const [state, short] of Object.entries(names)) {
    mockServices(t, { nominatim: { address: { town: "Hornsby", state } } });
    assert.equal(await reverseGeocode((latitude -= 0.01), 151), `Hornsby, ${short}`);
    mockServices(t, { bigdatacloud: { locality: "Hornsby", principalSubdivision: state } });
    assert.equal(await reverseGeocode((latitude -= 0.01), 151), `Hornsby, ${short}`);
  }
  mockServices(t, { nominatim: { address: { town: "Hornsby" } } });
  assert.equal(await reverseGeocode((latitude -= 0.01), 151), "Hornsby");
});

test("everyone who asks for a place while it is looked up gets the same answer", async (t) => {
  let answer;
  const requests = mockServices(t, {
    own: () =>
      new Promise((resolve) => (answer = () => resolve(Response.json({ address: "5 Test St" })))),
  });
  const lookups = [1, 2, 3].map(() => reverseGeocode(latitude, 151));
  assert.equal(requests.length, 1);
  answer();
  assert.deepEqual(await Promise.all(lookups), ["5 Test St", "5 Test St", "5 Test St"]);
  assert.equal(await reverseGeocode(latitude, 151), "5 Test St");
  assert.equal(requests.length, 1);
});

test("services that do not answer are asked once, and again after a minute", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1e12 });
  const silent = (signal) =>
    new Promise((resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason));
    });
  const requests = mockServices(t, { own: silent, bigdatacloud: silent, nominatim: silent });
  const answers = [];
  // One question per second, as during a drive
  for (let second = 0; second < 60; second++) {
    reverseGeocode(latitude, 151).then((address) => answers.push(address));
    t.mock.timers.tick(1000);
    await new Promise(setImmediate);
  }
  assert.equal(requests.length, 3);
  assert.equal(answers[0], coordinateText(latitude, 151));
  t.mock.timers.tick(15000);
  reverseGeocode(latitude, 151);
  assert.equal(requests.length, 4);
});

test("a service that starts to answer and then stops does not block the others", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 2e12 });
  const stuck = (signal) => ({
    ok: true,
    json: () =>
      new Promise((resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason));
      }),
  });
  mockServices(t, { own: stuck, bigdatacloud: { locality: "Hornsby" } });
  const lookup = reverseGeocode(latitude, 151);
  await new Promise(setImmediate);
  t.mock.timers.tick(4000);
  assert.equal(await lookup, "Hornsby");
});

test("an answer that makes no sense counts as none", async (t) => {
  mockServices(t, { bigdatacloud: { locality: "Hornsby", principalSubdivision: 7 } });
  assert.equal(await reverseGeocode(latitude, 151), coordinateText(latitude, 151));
});

test("coordinates that stand in for an address are recognised", () => {
  assert.equal(coordinateText(-33.86881, 151.20929), "-33.8688°, 151.2093°");
  assert.equal(isCoordinates(coordinateText(-33.86881, 151.20929)), true);
});
