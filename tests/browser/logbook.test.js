// A saved trip stays as the driver left it, whatever happens to the app.
import assert from "node:assert/strict";
import { test } from "node:test";
import { addTrip, homeNetworkUrl, openApp, runningTrip, stored, trip } from "./app.js";

const storedIds = async (page) => (await stored(page, "easylog_trips")).map(({ id }) => id);
const oneTrip = { easylog_vehicles: ["CAR-1"], easylog_trips: [trip()] };

// Leaves no room at all. What fills the storage belongs to another app of the same site.
const fillStorage = (page) =>
  page.evaluate(() => {
    let filling = "";
    for (let size = 4194304; size >= 1; size /= 2) {
      try {
        localStorage.setItem("other_app", filling + "x".repeat(size));
        filling += "x".repeat(size);
      } catch {}
    }
  });

const endTrip = async (page, reason = "") => {
  await page.getByRole("button", { name: /End Trip & Save Logbook/ }).click();
  await page.getByPlaceholder("e.g. Client visit and site inspection").fill(reason);
  await page.getByRole("button", { name: /Save to Logbook/ }).click();
};

test("a full storage does not close the app, and the trip is saved when there is room", async () => {
  const storage = { ...oneTrip, easylog_active_trip: runningTrip({ distance: 12.3 }) };
  await openApp({ storage }, async (page) => {
    await fillStorage(page);
    // With a long reason the saved trip needs more room than the running one had.
    await endTrip(page, "Delivery of the parts for the new kitchen. ".repeat(20));
    await page.waitForTimeout(300);
    assert.notEqual(await page.locator("#root > *").count(), 0, "the screen is empty");
    await page.getByRole("heading", { name: "Trip Not Saved Yet" }).waitFor();
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await page
      .getByRole("alert")
      .getByText(/your last change is not saved/)
      .waitFor();
    // What was stored before is still there. After a restart the trip is running.
    assert.deepEqual(await storedIds(page), ["trip-1"]);
    assert.equal((await stored(page, "easylog_active_trip")).id, "running");
    await page.evaluate(() => localStorage.removeItem("other_app"));
    await addTrip(page, { from: 20000, to: 20040 });
    const ids = await storedIds(page);
    assert.deepEqual([ids.length, ids.includes("running")], [3, true]);
    assert.equal(await stored(page, "easylog_active_trip"), null);
    await page.getByRole("alert").waitFor({ state: "detached" });
  });
});

test("a trip keeps the time of its end when the storage is full", async () => {
  const storage = { ...oneTrip, easylog_active_trip: runningTrip({ distance: 12.3 }) };
  await openApp({ storage }, async (page) => {
    await fillStorage(page);
    await page.getByRole("button", { name: /End Trip & Save Logbook/ }).click();
    const endedAt = await page.evaluate(() => Date.now());
    await page.clock.fastForward("10:00");
    // Another window makes room and stores a car. The app puts what is not stored yet on top.
    await page.evaluate(() => {
      localStorage.removeItem("other_app");
      localStorage.setItem("easylog_vehicles", '["CAR-1","CAR-2"]');
      window.dispatchEvent(new StorageEvent("storage", { key: "easylog_vehicles" }));
    });
    await page.getByRole("button", { name: /Save to Logbook/ }).click();
    const { end } = (await stored(page, "easylog_trips")).find(({ id }) => id === "running");
    assert.ok(Math.abs(Date.parse(end.timestamp) - endedAt) < 5000, end.timestamp);
    assert.deepEqual(await stored(page, "easylog_vehicles"), ["CAR-1", "CAR-2"]);
  });
});

test("a photo is stored small enough for a full logbook", async () => {
  const storage = {
    easylog_vehicles: ["CAR-1"],
    easylog_tracking_mode: "camera",
    easylog_trips: [trip({ from: 85000, distance: 10 })],
  };
  await openApp({ storage }, async (page) => {
    // As large as a phone camera makes it, and with many colours.
    const photo = await page.evaluate(async () => {
      const canvas = document.createElement("canvas");
      [canvas.width, canvas.height] = [4000, 3000];
      const drawing = canvas.getContext("2d");
      for (let i = 0; i < 30000; i++) {
        drawing.fillStyle = `hsl(${(i * 47) % 360} 60% ${20 + ((i * 13) % 60)}%)`;
        drawing.fillRect((i * 911) % 4000, (i * 577) % 3000, 40, 40);
      }
      return canvas.toDataURL("image/jpeg", 0.9).split(",")[1];
    });
    await page.getByRole("button", { name: /Start New Trip/ }).click();
    await page.locator("#scanner-gallery-input").setInputFiles({
      name: "dashboard.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.from(photo, "base64"),
    });
    await page.getByPlaceholder(/Enter reading|Analyzing/).fill("85010");
    await page.getByRole("button", { name: "Confirm Reading" }).click();
    await page.getByRole("button", { name: /End Trip/ }).waitFor();
    const { imageUrl } = (await stored(page, "easylog_active_trip")).start;
    const [width, height] = await page.evaluate(async (source) => {
      const image = new Image();
      image.src = source;
      await image.decode();
      return [image.width, image.height];
    }, imageUrl);
    assert.deepEqual([width, height], [1024, 768]);
  });
});

test("a running trip is discarded, but only after a question", async () => {
  for (const trackingMode of ["gps", "camera"]) {
    const storage = { ...oneTrip, easylog_active_trip: runningTrip({ trackingMode }) };
    await openApp({ storage }, async (page) => {
      const question = page.getByRole("dialog", { name: "Discard this trip?" });
      await page.getByTitle("Discard Trip").click();
      await question.getByRole("button", { name: "Cancel" }).click();
      assert.equal((await stored(page, "easylog_active_trip")).id, "running");
      await page.getByTitle("Discard Trip").click();
      await question.getByRole("button", { name: "Discard Trip" }).click();
      await page.getByText("Trip discarded").waitFor();
      assert.equal(await stored(page, "easylog_active_trip"), null);
      assert.deepEqual(await storedIds(page), ["trip-1"]);
    });
  }
});

// The card of a trip that waits for the review.
const card = (page, number) =>
  page.locator("div.rounded-2xl", { hasText: `Requires Verification #${number}` }).last();
const pending = { verificationStatus: "pending" };

test("confirming all trips at once keeps what was typed for each", async () => {
  const storage = {
    easylog_vehicles: ["CAR-1", "CAR-2"],
    easylog_trips: [trip({ id: "a", ...pending }), trip({ id: "b", ...pending }), trip()],
  };
  await openApp({ storage }, async (page) => {
    await page.getByRole("button", { name: /Review & Commit/ }).click();
    await card(page, 1).getByRole("button", { name: "Personal" }).click();
    await card(page, 1)
      .getByPlaceholder(/Client consultation/)
      .fill("School run");
    await card(page, 2)
      .getByPlaceholder(/Client consultation/)
      .fill("Quote");
    await card(page, 2)
      .getByPlaceholder(/Acme Corp/)
      .fill("Smith");
    await card(page, 2).locator("select").selectOption("CAR-2");
    await page.getByRole("button", { name: "Commit All (2)" }).click();
    await page.getByText(/All 2 trips verified/).waitFor();
    const saved = (await stored(page, "easylog_trips")).map((t) =>
      [t.id, t.verificationStatus, t.tripType, t.notes, t.clientName, t.registrationNumber].join(),
    );
    assert.deepEqual(saved, [
      "a,verified,personal,School run,,CAR-1",
      "b,verified,work,Quote,Smith,CAR-2",
      "trip-1,verified,work,,,CAR-1",
    ]);
  });
});

test("the map and the editor go on with what was typed in the queue", async () => {
  const storage = {
    easylog_vehicles: ["CAR-1"],
    easylog_trips: [trip({ id: "a", ...pending }), trip({ id: "b", ...pending })],
  };
  await openApp({ storage }, async (page) => {
    const saved = async () =>
      (await stored(page, "easylog_trips")).map((t) =>
        [t.id, t.verificationStatus, t.tripType, t.notes, t.clientName].join(),
      );
    const reason = (number) => card(page, number).getByPlaceholder(/Client consultation/);
    await page.getByRole("button", { name: /Review & Commit/ }).click();
    await reason(1).fill("Dentist");
    await reason(2).fill("Paint");
    await card(page, 2).getByRole("button", { name: "Map" }).click();
    const map = page.locator("div.fixed.inset-0", { hasText: "Trip Route Map" });
    await map.getByRole("button", { name: "Personal", exact: true }).click();
    await map.getByRole("button", { name: "Done" }).click();
    assert.deepEqual(await saved(), ["a,pending,work,Dentist,", "b,pending,personal,Paint,"]);
    await card(page, 1).getByRole("button", { name: "Personal" }).click();
    await card(page, 2)
      .getByPlaceholder(/Acme Corp/)
      .fill("Smith");
    await card(page, 1).getByRole("button", { name: "Full Edit" }).click();
    const notes = page.getByPlaceholder(/Client Meeting with XYZ/);
    assert.equal(await notes.inputValue(), "Dentist");
    await notes.fill("Dentist, 2 fillings");
    await page.getByRole("button", { name: /Save Trip/ }).click();
    await page.getByText("Dentist, 2 fillings").first().waitFor();
    const [first, second] = await saved();
    assert.match(first, /^a,\w+,personal,Dentist, 2 fillings,$/);
    assert.equal(second, "b,pending,personal,Paint,Smith");
  });
});

test("a trip tagged on the map while it is running is saved once", async () => {
  const storage = { ...oneTrip, easylog_active_trip: runningTrip({ distance: 12.345678901 }) };
  await openApp({ storage }, async (page) => {
    await page.getByRole("button", { name: "Map", exact: true }).click();
    await page.getByRole("button", { name: "Personal", exact: true }).last().click();
    await page.waitForTimeout(300);
    assert.deepEqual(await storedIds(page), ["trip-1"]);
    assert.equal((await stored(page, "easylog_active_trip")).tripType, "personal");
    await page.getByText("12.3 km").waitFor();
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await endTrip(page);
    await page.getByRole("heading", { name: "Trip Saved!" }).waitFor();
    assert.deepEqual(await storedIds(page), ["running", "trip-1"]);
  });
});

test("two open windows keep each other's trips", async () => {
  await openApp({ storage: oneTrip }, async (page, { context }) => {
    const other = await context.newPage();
    await other.goto(page.url());
    await addTrip(other, { from: 20000, to: 20040, notes: "from the other window" });
    await addTrip(page, { from: 30000, to: 30010, notes: "from this window" });
    const notes = (await stored(page, "easylog_trips")).map((t) => t.notes);
    assert.deepEqual(notes, ["from this window", "from the other window", ""]);
    await page.getByText("from the other window").waitFor();
    await other.getByText("from this window").waitFor();
  });
});

test("a trip deleted from an old installation does not come back", async () => {
  // The first versions of the app stored the trips under another name.
  const storage = { snaplog_trips: [trip({ notes: "Old trip" })], snaplog_vehicles: ["CAR-1"] };
  await openApp({ storage }, async (page) => {
    const oldTrip = page.getByRole("main").getByText("Old trip");
    await oldTrip.waitFor();
    await page.getByTitle("Edit Trip").click();
    await page.getByTitle("Delete Trip").click();
    await page.getByPlaceholder("PIN: 0000").fill("0000");
    await page.getByRole("button", { name: "Confirm Delete" }).click();
    await oldTrip.waitFor({ state: "detached" });
    await page.reload();
    await page.getByText("No completed trips in logbook yet.").waitFor();
  });
});

test("a new note changes nothing else in the trip", async () => {
  const saved = [
    trip({ id: "a", distance: 12.4 }),
    trip({ id: "b", from: 0, distance: 0.4, isCalibration: true, calibrationDrift: 0 }),
  ].map((t) => ({ ...t, start: { ...t.start, timestamp: "2026-02-10T09:45:30.123+11:00" } }));
  const storage = { easylog_vehicles: ["CAR-1"], easylog_trips: saved };
  await openApp({ storage }, async (page) => {
    for (const [i, before] of saved.entries()) {
      await page.getByTitle("Edit Trip").nth(i).click();
      await page.getByPlaceholder(/Client Meeting with XYZ/).fill("Roof repair");
      await page.getByRole("button", { name: /Save Trip/ }).click();
      await page.getByText("Roof repair").nth(i).waitFor();
      const after = (await stored(page, "easylog_trips")).find(({ id }) => id === before.id);
      assert.deepEqual(after, { ...JSON.parse(JSON.stringify(before)), notes: "Roof repair" });
    }
  });
});

test("the first calibration of a car adds no distance", async () => {
  const work = trip({ registrationNumber: "VAN-2", distance: 100 });
  const storage = { easylog_vehicles: ["CAR-1", "VAN-2"], easylog_trips: [work] };
  await openApp({ storage }, async (page) => {
    await page.getByTitle(/Odometer Calibration/).click();
    await page.getByPlaceholder("0", { exact: true }).fill("85000");
    await page.getByRole("button", { name: /Confirm Calibration/ }).click();
    await page.getByText(/Odometer calibrated for CAR-1/).waitFor();
    const [first] = await stored(page, "easylog_trips");
    assert.deepEqual([first.start.value, first.end.value, first.distance], [85000, 85000, 0]);
    // Business use is still all that was driven.
    await page.getByText("100%", { exact: true }).waitFor();
  });
});

test("a phone that opens the app over http can save trips too", async () => {
  await openApp({ storage: oneTrip, url: homeNetworkUrl }, async (page) => {
    assert.equal(await page.evaluate(() => isSecureContext), false);
    await page.getByTitle("Edit Trip").click();
    await page.getByPlaceholder(/Client Meeting with XYZ/).fill("Roof repair");
    await page.getByRole("button", { name: /Save Trip/ }).click();
    await page.getByRole("main").getByText("Roof repair").waitFor();
    await addTrip(page, { from: 20000, to: 20040 });
    const [added, edited] = await stored(page, "easylog_trips");
    assert.deepEqual([added.end.value, edited.notes], [20040, "Roof repair"]);
    assert.notEqual(added.id, edited.id);
  });
});

test("damaged data does not lead to an empty screen", async () => {
  const good = trip({ notes: "Still here" });
  for (const damaged of [
    { easylog_active_trip: {}, easylog_trips: [good] },
    { easylog_vehicles: "null", easylog_trips: [good, null, { id: "b" }, 7] },
    { easylog_trips: "[{", easylog_backups: [{ timestamp: good.end.timestamp, data: [good] }] },
  ]) {
    await openApp({ storage: damaged }, async (page) => {
      await page.getByText("Still here").waitFor();
      await addTrip(page, { from: 20000, to: 20040 });
      const ids = await storedIds(page);
      assert.deepEqual([ids.length, ids.includes("trip-1")], [2, true]);
    });
  }
});
