// The place is set before the first date is used. Sydney has daylight saving time in December.
process.env.TZ = "Australia/Sydney";
import assert from "node:assert/strict";
import { test } from "node:test";
import { financialYearStart, isWithinDays, localDay } from "../../src/utils/dates.js";

test("the day is the one where the user is", () => {
  assert.equal(localDay(new Date("2026-12-21T13:30:00Z")), "2026-12-22", "00:30 in Sydney");
  assert.equal(localDay(new Date("2026-06-30T13:59:00Z")), "2026-06-30", "23:59 in Sydney");
  process.env.TZ = "America/Los_Angeles";
  assert.equal(localDay(new Date("2026-12-22T07:30:00Z")), "2026-12-21", "23:30 in Los Angeles");
  process.env.TZ = "Australia/Sydney";
});

test("the financial year starts on 1 July", () => {
  assert.equal(financialYearStart("2026-06-30"), "2025-07-01");
  assert.equal(financialYearStart("2026-07-01"), "2026-07-01");
  assert.equal(financialYearStart("2027-01-15"), "2026-07-01");
});

test("a period holds its first and its last day completely", () => {
  for (const zone of ["Australia/Sydney", "Australia/Perth", "America/Los_Angeles"]) {
    process.env.TZ = zone;
    const at = (day, hour) => new Date(2026, 6, day, hour, 30).toISOString();
    const inJuly = (timestamp) => isWithinDays(timestamp, "2026-07-01", "2026-07-02");
    assert.deepEqual(
      [at(1, 0), at(1, 23), at(2, 0), at(2, 23)].map(inJuly),
      [true, true, true, true],
      zone,
    );
    assert.deepEqual([at(0, 23), at(3, 0)].map(inJuly), [false, false], zone);
  }
  process.env.TZ = "Australia/Sydney";
  assert.equal(isWithinDays("2020-01-01T00:00:00Z", "", ""), true);
  assert.equal(isWithinDays("2020-01-01T00:00:00Z", "", "2019-12-31"), false);
});
