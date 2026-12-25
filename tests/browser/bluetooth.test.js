import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { now, openApp, stored, trip } from "./app.js";
import { connectCar, phone, twoCars } from "./phone.js";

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
const withTwoCars = { ...twoCars, easylog_trips: [trip({ from: 50000, distance: 10 })] };
const activeTrip = (page) => stored(page, "easylog_active_trip");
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

test("only a device that belongs to a car starts a trip", async () => {
  await openApp({ storage: withTwoCars, init: phone }, async (page) => {
    for (const [name, mac] of [
      ["JBL Flip 5", "00:11:22:33:44:55"],
      ["to", null],
      ["11:22:33:44:55:66", null],
    ]) {
      await connectCar(page, name, mac);
      await page.getByText(`"${name}" belongs to no car, so no trip was started.`).waitFor();
      assert.equal(await activeTrip(page), null);
    }
    await connectCar(page, "Mazda", null);
    await page.getByText("Distance Travelled").waitFor();
    assert.equal((await activeTrip(page)).registrationNumber, "CAR-2");
  });
});

test("no device starts a trip before a car is set up", async () => {
  await openApp({ init: phone }, async (page) => {
    await connectCar(page, "JBL Flip 5", "00:11:22:33:44:55");
    await page.getByText(/belongs to no car/).waitFor();
    assert.equal(await activeTrip(page), null);
  });
});

test("a car keeps its Bluetooth device and its calibration under a new plate", async () => {
  const calibration = { lastCalibrationDate: now.toISOString(), lastCalibrationOdometer: 50010 };
  const calibrated = { ...withTwoCars, "easylog_calibration_CAR-1": calibration };
  await openApp({ storage: calibrated, init: phone }, async (page) => {
    await page.getByTitle("Settings").click();
    await page.getByTitle("Edit Registration").first().click();
    const plate = page.locator('div.fixed input[value="CAR-1"]');
    await plate.fill("new-1 ");
    await page.locator('div.fixed input[value="new-1 "]').press("Enter");
    await page.waitForFunction(() => localStorage.easylog_vehicles.includes("NEW-1"));
    await page.getByText(/^CAR-1 is now NEW-1\. .+ start link, copy that link again\.$/).waitFor();
    await page.getByRole("button", { name: "Done", exact: true }).click();
    assert.deepEqual(await stored(page, "easylog_calibration_NEW-1"), calibration);
    assert.equal(await stored(page, "easylog_calibration_CAR-1"), null);
    await connectCar(page);
    await page.getByText("Distance Travelled").waitFor();
    const { registrationNumber, start } = await activeTrip(page);
    assert.deepEqual([registrationNumber, start.value], ["NEW-1", 50010]);
    assert.deepEqual(await stored(page, "easylog_vehicles"), ["CAR-2", "NEW-1"]);
  });
});

test("a device goes to the car that was just added", async () => {
  await openApp({ storage: withTwoCars, init: phone }, async (page) => {
    await openBluetooth(page);
    await page.getByPlaceholder(/Enter Rego/).fill("NEW-777");
    await page.getByPlaceholder(/Enter Rego/).press("Enter");
    await page.getByRole("button", { name: "Allocate to NEW-777" }).first().click();
    await page.getByRole("button", { name: /Save & Apply All/ }).click();
    const { vehicleMappings } = await stored(page, "easylog_bt_config");
    const devices = vehicleMappings.map(({ vehicleReg, deviceName }) => [vehicleReg, deviceName]);
    assert.deepEqual(devices.slice(0, 2), [
      ["CAR-1", "Toyota BT"],
      ["CAR-2", "Mazda"],
    ]);
    assert.equal(devices[2][0], "NEW-777");
    assert.ok(devices[2][1], "the new car has no device");
  });
});

// A car without a device gets the first one of the list. Nobody presses Save.
const withoutDevice = { easylog_vehicles: ["CAR-1"], easylog_trips: [trip()] };
const allocateDevice = async (page) => {
  await page.getByRole("button", { name: "Allocate to CAR-1" }).first().click();
  await page.getByText(/^Allocated ".+" \(MAC: .+\) to CAR-1!$/).waitFor();
};
const deviceOfCar = async (page) => {
  const config = await stored(page, "easylog_bt_config");
  return config?.vehicleMappings.find((entry) => entry.vehicleReg === "CAR-1")?.deviceName;
};

test("a test connection acts like the device of the car, which the app then knows", async () => {
  await openApp({ storage: withoutDevice, init: phone }, async (page) => {
    await openBluetooth(page);
    await page.getByRole("button", { name: "Simulate Connect" }).click();
    await page.getByText("Allocate a Bluetooth device to CAR-1 first.").waitFor();
    assert.equal(await activeTrip(page), null);
    await allocateDevice(page);
    await page.getByTitle("Test Bluetooth connection for CAR-1").click();
    await page.getByText("Distance Travelled").waitFor();
    assert.equal((await activeTrip(page)).registrationNumber, "CAR-1");
    const device = await deviceOfCar(page);
    await page.getByText(`Connected to Car (${device})! Auto-tracking started for CAR-1`).waitFor();
  });
});

test("a copied start link starts a trip, also when nobody has pressed Save", async () => {
  await openApp({ storage: withoutDevice, init: phone }, async (page, { context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await openBluetooth(page);
    await allocateDevice(page);
    await page
      .getByRole("button", { name: /iPhone/ })
      .first()
      .click();
    await page.getByRole("button", { name: "Copy", exact: true }).first().click();
    await page.getByRole("button", { name: "Copied", exact: true }).waitFor();
    const link = await page.evaluate(() => navigator.clipboard.readText());
    await page.getByLabel("Close modal").click();
    assert.equal(new URL(link).searchParams.get("device"), await deviceOfCar(page));
    await page.goto(link);
    await page.getByText("Distance Travelled").waitFor();
    assert.equal((await activeTrip(page)).registrationNumber, "CAR-1");
  });
});

test("the profile for Tasker can be read, whatever the car and its device are called", async () => {
  const [plate, deviceName] = ["R&D <1>", "Tom & Jerry's <Audio>"];
  const named = { ...car, vehicleReg: plate, deviceName };
  const { easylog_trips } = storage;
  const easylog_bt_config = { enabled: true, ...named, vehicleMappings: [named] };
  const oddNames = { easylog_vehicles: [plate], easylog_trips, easylog_bt_config };
  await openApp({ storage: oddNames }, async (page) => {
    await openBluetooth(page);
    await page
      .getByRole("button", { name: /Tasker/ })
      .first()
      .click();
    const link = await page.locator("div.fixed input[readonly]").first().inputValue();
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: /Download EasyLog_Car_Bluetooth/ }).click(),
    ]);
    const text = await readFile(await download.path(), "utf8");
    const texts = await page.evaluate((xml) => {
      const file = new DOMParser().parseFromString(xml, "application/xml");
      return [...file.querySelectorAll("nme, Str, parsererror")].map((e) => e.textContent);
    }, text);
    assert.deepEqual(texts.slice(0, 5), [
      `EasyLog Car BT - ${plate}`,
      deviceName,
      car.deviceMacAddress,
      "EasyLog Start Trip",
      link,
    ]);
  });
});
