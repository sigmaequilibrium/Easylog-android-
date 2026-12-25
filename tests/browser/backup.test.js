// Nothing replaces the logbook without a question, and a backup brings back all that was in it.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { addFix } from "../../src/services/distance.js";
import { addTrip, openApp, runningTrip, stored, trip } from "./app.js";
import { connectCar, phone, twoCars } from "./phone.js";

const photo = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
const first = trip({ id: "a" });
const withPhoto = { ...first, end: { ...first.end, imageUrl: photo } };
// Where the browser of the tests says it is. So the running trip gets no farther.
const lastFix = { latitude: -33.8688, longitude: 151.2093, accuracy: 5, time: 1770678000000 };
const logbook = {
  easylog_vehicles: ["CAR-1"],
  easylog_trips: [withPhoto, trip({ id: "b", hoursAgo: 5 })],
  easylog_active_trip: addFix(runningTrip({ distance: 14.6 }), lastFix, "km"),
};
// The running trip of a file ends where it was when the file was made.
const { time, ...place } = lastFix;
const timestamp = new Date(time).toISOString();
const restored = {
  ...logbook,
  easylog_active_trip: {
    ...logbook.easylog_active_trip,
    stop: {
      timestamp,
      distance: 14.6,
      location: { ...place, timestamp, address: "-33.8688°, 151.2093°" },
      byCar: false,
    },
  },
};
const settings = {
  easylog_bt_config: { deviceName: "Hilux", vehicleReg: "CAR-1", autoEndTrip: true },
  easylog_calibration_CAR: { lastCalibrationDate: "2026-02-01T00:00:00Z" },
  easylog_home_work_config: { isItinerantWorker: true },
  easylog_passenger_mode: "true",
  easylog_place_rules: [{ keyword: "Bunnings" }],
  easylog_push_preferences: { enabled: false },
  easylog_tracking_mode: "camera",
  easylog_wake_lock: "false",
  easylog_high_accuracy: "false",
};
const asStored = (value) => JSON.parse(JSON.stringify(value));

const idsOf = (trips) => trips.map(({ id }) => id);
const storedIds = async (page) => idsOf(await stored(page, "easylog_trips"));

const openSettings = (page) => page.getByTitle("Settings", { exact: true }).click();
const openBackups = async (page) => {
  await openSettings(page);
  await page.getByRole("button", { name: "5. Backup" }).click();
};
const download = async (page, button) => {
  const [file] = await Promise.all([page.waitForEvent("download"), button.click()]);
  const text = await readFile(await file.path(), "utf8");
  return { name: file.suggestedFilename(), content: JSON.parse(text) };
};
const importFile = (page, text) =>
  page.locator('input[type="file"][accept=".json"]').setInputFiles({
    name: "backup.json",
    mimeType: "application/json",
    buffer: Buffer.from(text),
  });

const question = (page) => page.getByRole("dialog", { name: "Restore this backup?" });
const restore = (page) => question(page).getByRole("button", { name: "Restore" }).click();

test("a snapshot is restored after a question, and the photos and the running trip stay", async () => {
  const snapshot = { id: "s1", timestamp: "2026-02-09T00:00:00Z", tripCount: 1, sizeBytes: 500 };
  const storage = { ...logbook, easylog_backups: [{ ...snapshot, data: [first] }] };
  await openApp({ storage }, async (page) => {
    await openBackups(page);
    await page.getByRole("button", { name: "Browser Cache" }).click();
    await page.getByTitle("Restore this version").click();
    await question(page).getByText("In your logbook now: 2 trips.").waitFor();
    await question(page)
      .getByText(/In the backup: 1 trip, saved on/)
      .waitFor();
    await question(page).getByRole("button", { name: "Cancel" }).click();
    assert.deepEqual(await storedIds(page), ["a", "b"]);
    await page.getByTitle("Restore this version").click();
    await restore(page);
    await page.getByText("Snapshot restored successfully").waitFor();
    const trips = await stored(page, "easylog_trips");
    assert.deepEqual([trips.length, trips[0].end.imageUrl], [1, photo]);
    assert.equal((await stored(page, "easylog_active_trip")).id, "running");
    // The replaced trips can be brought back in the same way.
    assert.deepEqual(idsOf((await stored(page, "easylog_backups"))[0].data), ["a", "b"]);
  });
});

test("an exported backup brings everything back on another device", async () => {
  let backup;
  await openApp({ storage: logbook }, async (page) => {
    await openBackups(page);
    backup = await download(page, page.getByRole("button", { name: "Export Latest Backup" }));
  });
  assert.equal(backup.name, "easylog-backup-2026-02-10.json");
  await openApp({}, async (page) => {
    await openBackups(page);
    await importFile(page, JSON.stringify(backup.content));
    await restore(page);
    await page.getByText("Trips restored successfully").waitFor();
    for (const key of Object.keys(restored)) {
      assert.deepEqual(await stored(page, key), asStored(restored[key]), key);
    }
    await page.getByRole("button", { name: "Save to Logbook" }).click();
    await page.getByText("Trip saved (14.6 km)").waitFor();
  });
});

test("a file that is no backup changes nothing", async () => {
  await openApp({ storage: logbook }, async (page) => {
    await openBackups(page);
    for (const text of [
      '[{"name":"Milk"}]',
      '{"history":[{"url":"https://example.com"}]}',
      "[]",
      '{"foo":1}',
      "no JSON",
    ]) {
      const alerted = page.waitForEvent("dialog").then(async (alert) => {
        await alert.accept();
        return alert.message();
      });
      await importFile(page, text);
      assert.equal(await alerted, "Invalid backup file format.", text);
      assert.deepEqual(await storedIds(page), ["a", "b"]);
    }
  });
});

// A folder of the browser itself stands in for one on the device.
const useTestFolder = () => {
  window.showDirectoryPicker = () => navigator.storage.getDirectory();
};
const connectFolder = async (page) => {
  await openBackups(page);
  await page.getByRole("button", { name: /Select Backup Folder on Device/ }).click();
  await page.getByText("Backup folder connected").waitFor();
};
// Waits until the folder holds copies with these numbers of trips, the oldest first.
const waitForCopies = (page, tripCounts) =>
  page.waitForFunction(
    async (wanted) => {
      const root = await navigator.storage.getDirectory();
      const folder = await root.getDirectoryHandle("easylog", { create: true });
      const found = [];
      try {
        for await (const [name, file] of folder.entries()) {
          const text = await (await file.getFile()).text();
          found.push(`${name} ${text && JSON.parse(text).history.length}`);
        }
      } catch {
        // The app is writing. Chromium has just renamed the temporary file of a copy.
        return false;
      }
      return (
        found
          .sort()
          .map((copy) => copy.split(" ")[1])
          .join() === wanted
      );
    },
    tripCounts.join(),
    { timeout: 5000 },
  );

test("a chosen backup folder is connected at once and gets a copy of every change", async () => {
  await openApp({ storage: logbook, init: useTestFolder }, async (page) => {
    await connectFolder(page);
    await page.getByText("Connected Folder:").waitFor();
    assert.equal(await page.getByTitle("Restore this version").count(), 1);
    await waitForCopies(page, [2]);
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await addTrip(page, { from: 20000, to: 20040 });
    await waitForCopies(page, [2, 3]);
    await openBackups(page);
    await page.getByTitle("Restore this version").nth(1).waitFor();
  });
});

test("a copy in the folder brings the trips back", async () => {
  await openApp({ storage: logbook, init: useTestFolder }, async (page) => {
    // The app may have been closed since the folder was chosen.
    await page.evaluate(
      async (history) => {
        const root = await navigator.storage.getDirectory();
        const folder = await root.getDirectoryHandle("easylog", { create: true });
        const file = await folder.getFileHandle("backup-2026-02-09.json", { create: true });
        const writer = await file.createWritable();
        await writer.write(JSON.stringify({ history, activeTrip: null }));
        await writer.close();
        const opened = indexedDB.open("EasyLogDB", 1);
        await new Promise((resolve) => (opened.onsuccess = resolve));
        const handles = opened.result.transaction("handles", "readwrite").objectStore("handles");
        const saved = handles.put(root, "root_dir_handle");
        await new Promise((resolve) => (saved.onsuccess = resolve));
      },
      [first],
    );
    await page.reload();
    await openBackups(page);
    await page.getByTitle("Restore this version").click();
    await page.waitForTimeout(300);
    assert.deepEqual(await storedIds(page), ["a", "b"], "there was no question");
    assert.equal(await page.getByText("0 trips").count(), 0, "the copy is said to be empty");
    await restore(page);
    await page.getByText("External snapshot restored").waitFor();
    assert.deepEqual(await stored(page, "easylog_trips"), asStored([withPhoto]));
    await waitForCopies(page, [1, 1]);
  });
});

test("archive and reset keeps the cars and settings, and the archive holds everything", async () => {
  let archive;
  const storage = { ...logbook, ...settings, easylog_gemini_key: "secret" };
  await openApp({ storage }, async (page) => {
    await openBackups(page);
    await page.getByRole("button", { name: "Archive & Reset", exact: true }).click();
    archive = await download(page, page.getByRole("button", { name: "Confirm Reset" }));
    await page.getByText("System archived and reset successfully.").waitFor();
    for (const key of [...Object.keys(settings), "easylog_gemini_key", "easylog_vehicles"]) {
      assert.notEqual(await stored(page, key), null, `${key} is gone`);
    }
    assert.deepEqual(await storedIds(page), []);
    assert.equal(await stored(page, "easylog_active_trip"), null);
    assert.deepEqual(await stored(page, "easylog_backups"), []);
    await page.reload();
    await page.getByText("No completed trips in logbook yet.").waitFor();
  });
  assert.equal(JSON.stringify(archive.content).includes("secret"), false);
  await openApp({}, async (page) => {
    await openBackups(page);
    await importFile(page, JSON.stringify(archive.content));
    await restore(page);
    await page.getByText("Full archive restored successfully").waitFor();
    for (const [key, value] of Object.entries({ ...restored, ...settings })) {
      const expected = typeof value === "string" ? value : JSON.stringify(value);
      assert.equal(await page.evaluate((name) => localStorage.getItem(name), key), expected, key);
    }
    // The settings are in use without a restart.
    await page.getByRole("button", { name: "Save to Logbook" }).click();
    await page.getByText("Passenger Mode Active", { exact: true }).waitFor();
    await page.getByRole("button", { name: /Start New Trip/ }).waitFor();
  });
});

test("the odometer of a car goes on after its trips were archived", async () => {
  const storage = { ...twoCars, easylog_trips: [trip({ from: 45200, distance: 100 })] };
  await openApp({ storage, init: phone }, async (page) => {
    await openBackups(page);
    await page.getByRole("button", { name: "Archive & Reset", exact: true }).click();
    await download(page, page.getByRole("button", { name: "Confirm Reset" }));
    await page.getByRole("button", { name: /Start GPS Trip/ }).click();
    const reading = page.locator('div.fixed input[type="number"]');
    assert.equal(await reading.inputValue(), "45300");
    // What the car has driven since then is missing in the new logbook.
    await reading.fill("45350");
    await page.getByRole("button", { name: "Start Live GPS Tracking" }).click();
    await page.getByText("+ 50 km", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Skip", exact: true }).click();
    await page.getByTitle("Discard Trip").click();
    await page.getByRole("dialog").getByRole("button", { name: "Discard Trip" }).click();
    // It is still known in the other unit and under another plate.
    await openSettings(page);
    await page.getByRole("button", { name: "Imperial (Miles - mi)" }).click();
    await page.getByTitle("Edit Registration").first().click();
    await page.locator('input[value="CAR-1"]').fill("NEW-1");
    await page.keyboard.press("Enter");
    await page.reload();
    await connectCar(page);
    const { registrationNumber, start } = await stored(page, "easylog_active_trip");
    assert.deepEqual([registrationNumber, start.value], ["NEW-1", 28148]);
  });
});

test("another unit converts the saved trips, or only the label, after a question", async () => {
  const storage = { easylog_vehicles: ["CAR-1"], easylog_trips: [trip({ distance: 100 })] };
  const numbers = async (page) => {
    const [{ start, end, distance }] = await stored(page, "easylog_trips");
    return [await stored(page, "easylog_unit"), start.value, end.value, distance];
  };
  const choose = async (page, unit, answer) => {
    await page.getByRole("button", { name: unit }).click();
    await page.getByRole("dialog").getByRole("button", { name: answer }).click();
    await page.getByRole("dialog").waitFor({ state: "detached" });
  };
  await openApp({ storage }, async (page) => {
    const kilometers = await numbers(page);
    await openSettings(page);
    await choose(page, "Imperial (Miles - mi)", "Cancel");
    assert.deepEqual(await numbers(page), kilometers);
    await choose(page, "Imperial (Miles - mi)", "Convert to miles");
    assert.deepEqual(await numbers(page), ["mi", 6213.71, 6275.85, 62.14]);
    const [snapshot] = await stored(page, "easylog_backups");
    assert.deepEqual([snapshot.unit, snapshot.data[0].distance], ["km", 100]);
    await choose(page, "Metric (Kilometers - km)", "Convert to kilometers");
    const [unit, ...back] = await numbers(page);
    assert.equal(unit, "km");
    for (const [i, value] of back.entries()) {
      assert.ok(Math.abs(value - [10000, 10100, 100][i]) <= 0.1, `${value} after both changes`);
    }
    await choose(page, "Imperial (Miles - mi)", "Keep the numbers, change the label");
    assert.deepEqual(await numbers(page), ["mi", ...back]);
  });
});
