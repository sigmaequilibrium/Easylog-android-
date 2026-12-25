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

test("no button sticks out of its box on a narrow phone", async () => {
  const place = { address: "1 George St, Sydney", latitude: -33.8688, longitude: 151.2093 };
  const waiting = Array.from({ length: 12 }, (_, i) =>
    trip({ id: `trip-${i}`, hoursAgo: i + 1, verificationStatus: "pending" }),
  );
  const storage = {
    easylog_vehicles: ["CAR-1"],
    easylog_trips: waiting,
    easylog_home_work_config: { home: place, work: place },
  };
  // How many pixels of the button are not in the box, whose padding stays free.
  const sticksOut = (button, box) =>
    button.evaluate((element, selector) => {
      const around = element.closest(selector);
      const { paddingRight } = getComputedStyle(around);
      const edge = around.getBoundingClientRect().right - parseFloat(paddingRight);
      return Math.max(0, Math.round(element.getBoundingClientRect().right - edge));
    }, box);
  for (const width of [320, 360, 375, 390]) {
    await openApp({ width, storage }, async (page) => {
      const found = [];
      const check = async (button, box) => {
        const pixels = await sticksOut(button, box);
        if (pixels > 0) found.push(`${await button.innerText()}: ${pixels} px`);
      };
      await check(page.getByRole("button", { name: "Review & Commit (12)" }), ".rounded-2xl");
      await page.getByTitle("Edit Trip").first().click();
      await check(page.getByRole("button", { name: "Save Trip" }), ".border-t");
      await page.getByRole("button", { name: "Cancel" }).click();
      await page.getByTitle("Settings").click();
      await page.getByRole("button", { name: "3. Home & Work" }).click();
      const radius = page.getByRole("button", { name: "600m" });
      assert.equal(await radius.count(), 2);
      for (const button of await radius.all()) await check(button, ".rounded-xl");
      assert.deepEqual(found, [], `on a ${width} px screen`);
    });
  }
});

test("every page of the settings starts at its top", async () => {
  await openApp({ storage: oneTrip }, async (page) => {
    await page.getByTitle("Settings").click();
    const next = page.getByRole("button", { name: /^Next: / });
    const content = page.locator("div.fixed .overflow-y-auto").first();
    const isBelowTop = () => content.evaluate((element) => element.scrollTop > 0);
    for (let pages = 0; pages < 5; pages++) {
      const title = await next.innerText();
      await next.scrollIntoViewIfNeeded();
      assert.ok(await isBelowTop(), `"${title}" is visible without scrolling`);
      await next.click();
      assert.equal(await isBelowTop(), false, `after "${title}"`);
    }
  });
});

test("the title of the calibration has room above and below it", async () => {
  await openApp({ storage: oneTrip }, async (page) => {
    await page.getByTitle(/Odometer Calibration/).click();
    const space = await page
      .getByRole("heading", { name: "ATO Odometer Calibration" })
      .evaluate((title) => {
        const header = title.closest(".bg-gradient-to-r").getBoundingClientRect();
        const text = title.parentElement.getBoundingClientRect();
        return Math.min(text.top - header.top, header.bottom - text.bottom);
      });
    assert.ok(space >= 12, `only ${space} px`);
  });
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
