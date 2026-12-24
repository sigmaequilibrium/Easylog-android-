// The list and the export go by the days of the place where the user is, here Sydney.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { addTrip, openApp, trip } from "./app.js";

const exportCsv = async (page) => {
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: /Export CSV/ }).click(),
  ]);
  return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) };
};

test("the list goes on to the next day while the app stays open", async () => {
  const storage = { easylog_vehicles: ["CAR-1"], easylog_trips: [trip({ notes: "Yesterday" })] };
  await openApp({ storage }, async (page, { context }) => {
    // Ten past midnight on 11 February. In UTC it is still the 10th.
    await context.clock.fastForward("14:10:00");
    await addTrip(page, { from: 20000, to: 20040, notes: "After midnight" });
    await page.getByRole("main").getByText("After midnight").waitFor();
    const { name, bytes } = await exportCsv(page);
    const text = bytes.toString();
    assert.match(text, /After midnight/);
    assert.match(text, /Yesterday/);
    assert.match(text, /Period: 01\/07\/2025 to 11\/02\/2026/);
    assert.equal(name, "easylog_logbook_2026-02-11.csv");
  });
});

test("a day that the user picked stays", async () => {
  const storage = { easylog_vehicles: ["CAR-1"], easylog_trips: [trip()] };
  await openApp({ storage }, async (page, { context }) => {
    const end = page.locator('input[type="date"]').last();
    await end.fill("2026-01-31");
    await context.clock.fastForward("24:00:00");
    assert.equal(await end.inputValue(), "2026-01-31");
    assert.equal(await page.getByTitle("Edit Trip").count(), 0);
  });
});

test("a spreadsheet can read the letters of an exported trip", async () => {
  const notes = "Home ↔ Work, Café";
  const storage = { easylog_vehicles: ["CAR-1"], easylog_trips: [trip({ notes })] };
  await openApp({ storage }, async (page) => {
    const { bytes } = await exportCsv(page);
    // Without this mark Excel takes the text for an older character set.
    assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
    assert.match(bytes.toString(), /"Home ↔ Work, Café"/);
  });
});
