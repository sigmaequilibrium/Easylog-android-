// Trips that ended without a connection get their addresses later.
import assert from "node:assert/strict";
import { test } from "node:test";
import { addTrip, openApp, stored, trip } from "./app.js";

const start = { latitude: -33.8688, longitude: 151.2093 };

test("a missing address is filled in, and what the user changes meanwhile stays", async () => {
  const unresolved = trip({
    verificationStatus: "pending",
    startLocation: { ...start, address: "-33.8688°, 151.2093°" },
    endLocation: { latitude: -33.815, longitude: 151.0011, address: "Tracking GPS route..." },
  });
  const typed = trip({ id: "typed", startLocation: { ...start, address: "The usual place" } });
  const answers = [];
  const lookUp = () => new Promise((resolve) => answers.push(resolve));
  const storage = { easylog_vehicles: ["CAR-1"], easylog_trips: [unresolved, typed] };
  await openApp({ storage, answers: { "reverse-geocode": lookUp } }, async (page) => {
    const waitForQuestion = async (count) => {
      for (let i = 0; i < 100 && answers.length < count; i++) await page.waitForTimeout(100);
      assert.equal(answers.length, count, "the number of addresses that were looked up");
    };
    await waitForQuestion(1);
    await addTrip(page, { from: 20000, to: 20040, notes: "Added meanwhile" });
    await page.getByRole("button", { name: /Review & Commit/ }).click();
    await page.getByRole("button", { name: "Commit All (1)" }).click();
    answers[0]({ address: "5 Test Street, Sydney" });
    await waitForQuestion(2);
    answers[1]({ address: "7 Test Street, Parramatta" });
    await page.getByRole("main").getByText("7 Test Street, Parramatta").waitFor();
    const [added, repaired, untouched] = await stored(page, "easylog_trips");
    assert.equal(added.notes, "Added meanwhile");
    assert.equal(repaired.verificationStatus, "verified");
    assert.deepEqual(
      [repaired.startLocation.address, repaired.start.location.address],
      ["5 Test Street, Sydney", "5 Test Street, Sydney"],
    );
    assert.equal(repaired.endLocation.address, "7 Test Street, Parramatta");
    assert.equal(untouched.startLocation.address, "The usual place");
    assert.equal(answers.length, 2, "an address that is known was looked up");
  });
});
