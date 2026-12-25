import assert from "node:assert/strict";
import { test } from "node:test";
import { now, openApp, stored, trip } from "./app.js";

const suggestion = {
  prediction: {
    predictedTripType: "work",
    confidence: 90,
    predictedClient: "Client",
    predictedCategory: "Client Visit",
    predictedReason: "Client meeting",
    tags: ["Work"],
    explanation: "A weekday trip.",
  },
};
const answers = { "predict-trip-tag": () => suggestion };
const written = { clientName: "Smith Family", notes: "Quote for 14 King St roof repair" };
const saved = async (page) => {
  const [{ clientName, notes }] = await stored(page, "easylog_trips");
  return { clientName, notes };
};
const applyOnMap = async (page) => {
  await page.getByTitle("View Route Map", { exact: true }).click();
  await page.getByRole("button", { name: /Apply AI Tag/ }).click();
};

test("an AI tag applied on the map keeps the client and notes of the driver", async () => {
  const storage = { easylog_vehicles: ["CAR-1"], easylog_trips: [trip(written)] };
  await openApp({ storage, answers }, async (page) => {
    await applyOnMap(page);
    await page.waitForTimeout(300);
    assert.deepEqual(await saved(page), written);
  });
});

test("an AI tag applied on the map fills an empty client and empty notes", async () => {
  const storage = { easylog_vehicles: ["CAR-1"], easylog_trips: [trip()] };
  await openApp({ storage, answers }, async (page) => {
    await applyOnMap(page);
    await page.waitForFunction(() =>
      localStorage.getItem("easylog_trips").includes("Client meeting"),
    );
    assert.deepEqual(await saved(page), { clientName: "Client", notes: "Client meeting" });
  });
});

test("a suggestion applied in the trip editor keeps the client and notes", async () => {
  const storage = { easylog_vehicles: ["CAR-1"], easylog_trips: [trip(written)] };
  await openApp({ storage, answers }, async (page) => {
    await page.getByTitle("Edit Trip").click();
    await page.getByRole("button", { name: /Predict Tags/ }).click();
    await page.getByRole("button", { name: /Apply Suggestion/ }).click();
    await page.getByRole("button", { name: /Save Trip/ }).click();
    await page.getByRole("button", { name: /Save Trip/ }).waitFor({ state: "detached" });
    assert.deepEqual(await saved(page), written);
  });
});

test("the map and the trip editor do not ask about a trip with the trip itself", async () => {
  const asked = [];
  const ask = (request) => {
    asked.push(request.postDataJSON().recentTrips.map(({ notes }) => notes));
    return suggestion;
  };
  const storage = {
    easylog_vehicles: ["CAR-1"],
    easylog_trips: [trip({ id: "a", notes: "This one" }), trip({ id: "b", notes: "Earlier" })],
  };
  await openApp({ storage, answers: { "predict-trip-tag": ask } }, async (page) => {
    await page.getByTitle("View Route Map", { exact: true }).first().click();
    await page.getByRole("button", { name: /Apply AI Tag/ }).waitFor();
    await page.getByRole("button", { name: "Done" }).click();
    await page.getByTitle("Edit Trip").first().click();
    await page.getByRole("button", { name: /Predict Tags/ }).click();
    await page.getByRole("button", { name: /Apply Suggestion/ }).waitFor();
    assert.deepEqual(asked, [["Earlier"], ["Earlier"]]);
  });
});

test("a late suggestion does not replace what the driver types at the end of a trip", async () => {
  let give;
  const answer = new Promise((resolve) => (give = resolve));
  const storage = {
    easylog_vehicles: ["CAR-1"],
    easylog_trips: [trip({ from: 50000, distance: 10 })],
    easylog_active_trip: {
      id: "active-1",
      status: "active",
      start: { value: 50010, timestamp: new Date(now.getTime() - 1800000).toISOString() },
      distance: 12.3,
      tripType: "work",
      registrationNumber: "CAR-1",
      trackingMode: "gps",
      startLocation: { latitude: -33.8688, longitude: 151.2093, address: "1 George St, Sydney" },
    },
  };
  await openApp({ storage, answers: { "predict-trip-tag": () => answer } }, async (page) => {
    await page.getByRole("button", { name: /End Trip & Save Logbook/ }).click();
    const client = page.getByPlaceholder("e.g. Acme Corp");
    const notes = page.getByPlaceholder("e.g. Client visit and site inspection");
    await client.fill(written.clientName);
    await notes.fill(written.notes);
    const answered = page.waitForResponse("**/api/predict-trip-tag");
    give(suggestion);
    await (await answered).finished();
    await page.waitForTimeout(300);
    assert.equal(await client.inputValue(), written.clientName);
    assert.equal(await notes.inputValue(), written.notes);
  });
});
