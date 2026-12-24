import assert from "node:assert/strict";
import { test } from "node:test";
import { parseOdometer } from "../../src/utils/odometer.js";

test("an odometer is read as whole units, however it is typed", () => {
  for (const typed of ["85010", "85010.4", "85010.9", "85,010", "85,010.4", " 85 010 "]) {
    assert.equal(parseOdometer(typed), 85010, `typed ${typed}`);
  }
  assert.equal(parseOdometer("0"), 0);
});

test("text without a number gives no reading", () => {
  for (const typed of ["", " ", "km", "."]) assert.ok(Number.isNaN(parseOdometer(typed)), typed);
});
