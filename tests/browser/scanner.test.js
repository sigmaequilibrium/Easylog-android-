import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { openApp, root, runningTrip, stored, trip } from "./app.js";

const cameraMode = {
  easylog_vehicles: ["CAR-1"],
  easylog_tracking_mode: "camera",
  easylog_trips: [trip({ from: 85000, distance: 10 })],
};
const openScanner = (page) => page.getByRole("button", { name: /Start New Trip/ }).click();
const closeScanner = (page) => page.locator("div.fixed button:has(svg.lucide-x)").first().click();
const readingField = (page) => page.locator('div.fixed input[type="number"]');
const aiLine = (page) => page.getByText("AI auto-detected from dashboard photo");

const livePicture = (page) =>
  page.waitForFunction(() => document.querySelector("video")?.videoWidth > 0);
// Any picture will do, the answer of the AI is made up in these tests.
const choosePhoto = (page) =>
  page.locator("#scanner-gallery-input").setInputFiles(path.join(root, "public/pwa-192x192.png"));

// An answer that the test gives when it is ready.
const laterAnswer = () => {
  let give;
  const answer = new Promise((resolve) => (give = resolve));
  return { answer: () => answer, give };
};

// The camera opens when the test lets it. Its streams are kept, to see whether they are stopped.
const heldCamera = () => {
  window.testStreams = [];
  const allowed = new Promise((resolve) => (window.letCameraOpen = resolve));
  const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async (constraints) => {
    await allowed;
    const stream = await open(constraints);
    window.testStreams.push(stream);
    return stream;
  };
};
const letCameraOpen = (page) => page.evaluate(() => window.letCameraOpen());
const cameraIsOff = (page) =>
  page.waitForFunction(
    () =>
      window.testStreams.length > 0 &&
      window.testStreams.every((s) => s.getTracks().every((t) => t.readyState === "ended")),
    null,
    { timeout: 5000 },
  );

test("the live camera shows a picture and takes a photo of it", async () => {
  let photo;
  const answers = {
    "analyze-odometer": (request) => {
      photo = request.postDataJSON().image;
      return { mileage: 85010 };
    },
  };
  await openApp({ storage: cameraMode, answers }, async (page) => {
    await openScanner(page);
    await livePicture(page);
    await page.getByTitle("Capture Photo").click();
    await aiLine(page).waitFor();
    assert.equal(await readingField(page).inputValue(), "85010");
    const brightest = await page.evaluate(async (source) => {
      const image = new Image();
      image.src = source;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const drawing = canvas.getContext("2d");
      drawing.drawImage(image, 0, 0);
      const { data } = drawing.getImageData(0, 0, image.width, image.height);
      return data.reduce((most, value, i) => (i % 4 === 3 ? most : Math.max(most, value)), 0);
    }, photo);
    assert.ok(brightest > 50, `the photo is black, its brightest value is ${brightest}`);
  });
});

test("the camera goes off when the scanner is closed", async () => {
  await openApp({ storage: cameraMode, init: heldCamera }, async (page) => {
    await openScanner(page);
    await letCameraOpen(page);
    await livePicture(page);
    await closeScanner(page);
    await cameraIsOff(page);
  });
});

test("the camera goes off when the scanner is closed while it is still starting", async () => {
  await openApp({ storage: cameraMode, init: heldCamera }, async (page) => {
    await openScanner(page);
    await closeScanner(page);
    await letCameraOpen(page);
    await cameraIsOff(page);
  });
});

test("a decimal point in a typed reading does not make it ten times larger", async () => {
  await openApp({ storage: cameraMode }, async (page) => {
    await openScanner(page);
    await page.getByRole("button", { name: /Enter Odometer Reading Manually/ }).click();
    await readingField(page).fill("85010.4");
    await page.getByRole("button", { name: "Confirm Reading" }).click();
    await page.getByRole("button", { name: /End Trip/ }).waitFor();
    assert.equal((await stored(page, "easylog_active_trip")).start.value, 85010);
    assert.equal(await page.getByText("Missed Trip Detected").count(), 0);
  });
});

test("a reading typed by the driver is not replaced by the AI", async () => {
  const { answer, give } = laterAnswer();
  await openApp({ storage: cameraMode, answers: { "analyze-odometer": answer } }, async (page) => {
    await openScanner(page);
    await choosePhoto(page);
    await page.getByPlaceholder("Analyzing...").fill("85020");
    const answered = page.waitForResponse("**/api/analyze-odometer");
    give({ mileage: 85070 });
    await (await answered).finished();
    await page.waitForTimeout(300);
    assert.equal(await readingField(page).inputValue(), "85020");
    assert.equal(await aiLine(page).count(), 0, "the typed reading is shown as the AI's");
  });
});

test("a reading corrected by the driver is no longer shown as the AI's", async () => {
  await openApp(
    { storage: cameraMode, answers: { "analyze-odometer": () => ({ mileage: 85070 }) } },
    async (page) => {
      await openScanner(page);
      await choosePhoto(page);
      await aiLine(page).waitFor();
      await readingField(page).fill("85020");
      await aiLine(page).waitFor({ state: "detached" });
    },
  );
});

test("calibration says so when the AI cannot read the photo", async () => {
  await openApp({ storage: { ...cameraMode, easylog_tracking_mode: "gps" } }, async (page) => {
    await page
      .getByTitle(/Odometer Calibration|Calibration Due/)
      .first()
      .click();
    await page.getByRole("button", { name: /Snap Dashboard Photo/ }).click();
    await choosePhoto(page);
    await page.getByText(/Could not detect an odometer reading/).waitFor();
  });
});

test("a car added at the end of a trip stays, with the client and the notes", async () => {
  const activeTrip = runningTrip({ trackingMode: "camera", from: 85010 });
  await openApp({ storage: { ...cameraMode, easylog_active_trip: activeTrip } }, async (page) => {
    await page.getByRole("button", { name: /End Trip/ }).click();
    await page.getByRole("button", { name: /Enter Odometer Reading Manually/ }).click();
    await readingField(page).fill("85030");
    await page.getByPlaceholder("Enter client name...").fill("Smith");
    await page.getByPlaceholder(/Client meeting/).fill("Quote");
    await page.locator("div.fixed select").selectOption("__NEW__");
    await page.getByPlaceholder("Enter Registration").fill("van-2");
    await page.locator("div.fixed button:has(svg.lucide-check)").first().click();
    await page.getByRole("button", { name: "Confirm Reading" }).click();
    await page.getByRole("heading", { name: "Trip Saved!" }).waitFor();
    const [{ registrationNumber, clientName, notes }] = await stored(page, "easylog_trips");
    assert.deepEqual([registrationNumber, clientName, notes], ["VAN-2", "Smith", "Quote"]);
  });
});
