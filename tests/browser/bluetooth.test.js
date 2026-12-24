import assert from "node:assert/strict";
import { test } from "node:test";
import { openApp, trip } from "./app.js";

const car = {
  vehicleReg: "CAR-1",
  deviceName: "Toyota BT",
  deviceMacAddress: "28:56:5A:11:42:F1",
  defaultTripType: "work",
  autoEndTrip: true,
};
const storage = {
  easylog_vehicles: ["CAR-1"],
  easylog_trips: [trip()],
  easylog_bt_config: { enabled: true, ...car, vehicleMappings: [car] },
};
const openBluetooth = async (page) => {
  await page.getByText("Car Bluetooth").first().click();
  await page.getByLabel("Close modal").waitFor();
};

// Texts in the open dialog that end outside a box around them. A box that scrolls is fine.
const cutOffTexts = (page) =>
  page.evaluate(() => {
    const dialog = [...document.querySelectorAll("div.fixed.inset-0")].pop();
    const found = [];
    const walker = document.createTreeWalker(dialog, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const text = document.createRange();
      text.selectNodeContents(walker.currentNode);
      const { left, right, width } = text.getBoundingClientRect();
      for (let box = walker.currentNode.parentElement; box && width; box = box.parentElement) {
        const { overflowX } = getComputedStyle(box);
        if (/auto|scroll/.test(overflowX) && box.scrollWidth > box.clientWidth) break;
        const edges = box.getBoundingClientRect();
        if (overflowX !== "visible" && (right > edges.right + 1 || left < edges.left - 1)) {
          found.push(walker.currentNode.textContent.trim());
          break;
        }
      }
    }
    return found;
  });

test("no text on the Bluetooth screen is cut off on a phone", async () => {
  for (const width of [360, 390, 430]) {
    await openApp({ width, storage }, async (page) => {
      await openBluetooth(page);
      assert.ok((await page.getByText(/^MAC: /).count()) > 5, "the device list is not there");
      assert.deepEqual(await cutOffTexts(page), [], `on a ${width} px screen`);
    });
  }
});

test("every automation tab shows the start link and the end link", async () => {
  await openApp({ storage }, async (page) => {
    await openBluetooth(page);
    for (const tab of [/iPhone/, /Samsung/, /Tasker/]) {
      await page.getByRole("button", { name: tab }).first().click();
      const links = page.locator("div.fixed input[readonly]");
      const values = await links.evaluateAll((fields) => fields.map((field) => field.value));
      const actions = values.map((link) => new URL(link).searchParams.get("action"));
      assert.deepEqual(actions, ["start_trip", "end_trip"], `on the tab ${tab}`);
    }
  });
});

test("the end link can be copied on the iPhone and Samsung tabs", async () => {
  await openApp({ storage }, async (page, { context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await openBluetooth(page);
    for (const tab of [/iPhone/, /Samsung/]) {
      await page.getByRole("button", { name: tab }).first().click();
      await page.getByRole("button", { name: "Copy", exact: true }).last().click();
      await page.getByRole("button", { name: "Copied", exact: true }).waitFor();
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      assert.equal(new URL(copied).searchParams.get("action"), "end_trip");
    }
  });
});
