// The sample trips show a new user what a logbook looks like. They are never a part of it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { addTrip, openApp, stored, trip } from "./app.js";

const samplesNote = (page) => page.getByText(/^These are sample trips/);
const addCar = async (page, plate) => {
  await page.getByTitle("Settings", { exact: true }).click();
  await page.getByPlaceholder(/Enter Rego/).fill(plate);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("button", { name: "Done", exact: true }).click();
};

test("the samples are marked, and are not saved, counted or exported", async () => {
  await openApp({}, async (page) => {
    assert.equal(await page.getByTitle("Edit Trip").count(), 2);
    assert.equal(await stored(page, "easylog_trips"), null);
    await samplesNote(page).waitFor();
    assert.equal(await page.getByText("Sample", { exact: true }).count(), 2);
    await page.getByText("0 trips", { exact: true }).waitFor();
    await page.getByText("0%", { exact: true }).waitFor();
    assert.equal(await page.getByText(/require verification/).count(), 0);
    assert.ok(await page.getByRole("button", { name: /Export CSV/ }).isDisabled());
  });
});

test("the samples go away with the first own car and do not come back", async () => {
  await openApp({}, async (page) => {
    await addCar(page, "mycar1");
    await samplesNote(page).waitFor({ state: "detached" });
    assert.deepEqual(await stored(page, "easylog_vehicles"), ["MYCAR1"]);
    // The first trip is for the own car and not for the one of a sample.
    await page.getByRole("button", { name: /Start GPS Trip/ }).click();
    const cars = page.locator("div.fixed select").first();
    assert.equal(await cars.inputValue(), "MYCAR1");
    assert.equal(await cars.locator("option").count(), 1);
    await page.reload();
    await page.getByText("No completed trips in logbook yet.").waitFor();
  });
});

test("the samples do not come back when the only trip is deleted", async () => {
  const storage = { easylog_vehicles: ["CAR-1"], easylog_trips: [trip({ notes: "Only one" })] };
  await openApp({ storage }, async (page) => {
    await page.getByTitle("Edit Trip").click();
    await page.getByTitle("Delete Trip").click();
    await page.getByPlaceholder("PIN: 0000").fill("0000");
    await page.getByRole("button", { name: "Confirm Delete" }).click();
    await page.getByRole("main").getByText("Only one").waitFor({ state: "detached" });
    await page.reload();
    await page.getByText("No completed trips in logbook yet.").waitFor();
    assert.deepEqual(await stored(page, "easylog_trips"), []);
    assert.deepEqual(await stored(page, "easylog_vehicles"), ["CAR-1"]);
  });
});

test("a trip that is typed over a sample stays", async () => {
  await openApp({}, async (page) => {
    await page.getByTitle("Edit Trip").first().click();
    await page.getByPlaceholder(/Client Meeting with XYZ/).fill("My first trip");
    await page.getByRole("button", { name: /Save Trip/ }).click();
    await page.getByRole("main").getByText("My first trip").waitFor();
    await addTrip(page, { from: 20000, to: 20040, notes: "My second trip" });
    await page.reload();
    const notes = (await stored(page, "easylog_trips")).map((t) => t.notes);
    assert.deepEqual(notes, ["My second trip", "My first trip"]);
    assert.equal(await samplesNote(page).count(), 0);
  });
});
