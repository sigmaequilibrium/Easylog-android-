import assert from "node:assert/strict";
import { test } from "node:test";
import { openApp, trip } from "./app.js";

const phoneWidths = [360, 390, 430];
const oneTrip = { easylog_vehicles: ["CAR-1"], easylog_trips: [trip()] };

test("nothing covers the photo buttons and the times in the trip editor", async () => {
  for (const width of [...phoneWidths, 768]) {
    await openApp({ width, storage: oneTrip }, async (page) => {
      await page.getByRole("button", { name: "Add Trip" }).click();
      const photoButtons = await page.getByTitle("Add Photo").all();
      assert.equal(photoButtons.length, 2);
      // A trial click fails when something else would get the tap.
      for (const button of photoButtons) await button.click({ trial: true, timeout: 5000 });
      for (const time of await page.locator('input[type="datetime-local"]').all()) {
        const box = await time.boundingBox();
        assert.ok(box.width >= 200, `a time has only ${box.width} px on a ${width} px screen`);
      }
    });
  }
});

test("the card of an unverified trip shows its distance and buttons on a phone", async () => {
  const storage = {
    easylog_vehicles: ["ABC-123"],
    easylog_trips: [
      trip({
        distance: 122.4,
        registrationNumber: "ABC-123",
        verificationStatus: "pending",
        triggerSource: "bluetooth",
      }),
    ],
  };
  for (const width of phoneWidths) {
    await openApp({ width, storage }, async (page) => {
      const card = page.locator("div.group", { hasText: "122.4" });
      const edge = await card.evaluate((element) => element.getBoundingClientRect().right);
      for (const part of [card.getByText("122.4 km"), card.getByTitle("Edit Trip")]) {
        const end = await part.evaluate((element) => {
          const text = document.createRange();
          text.selectNodeContents(element);
          return text.getBoundingClientRect().right;
        });
        assert.ok(end <= edge, `${Math.round(end - edge)} px are cut off on a ${width} px screen`);
      }
    });
  }
});

test("the buttons of a verified trip are visible without a mouse", async () => {
  const waitForButtons = (page, opacity) =>
    page.waitForFunction(
      (wanted) =>
        getComputedStyle(document.querySelector('[title="Edit Trip"]').parentElement).opacity ===
        wanted,
      opacity,
      { timeout: 5000 },
    );
  await openApp({ storage: oneTrip }, (page) => waitForButtons(page, "1"));
  await openApp({ width: 844, height: 390, storage: oneTrip }, (page) => waitForButtons(page, "1"));
  // With a mouse they still appear when it is over the card.
  await openApp({ width: 1280, height: 800, storage: oneTrip }, async (page) => {
    await waitForButtons(page, "0");
    await page.locator("div.group", { hasText: "2 Church St" }).hover();
    await waitForButtons(page, "1");
  });
});
