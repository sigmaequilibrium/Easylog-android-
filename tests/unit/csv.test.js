process.env.TZ = "Australia/Sydney";
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildLogbookCsv } from "../../src/utils/csv.js";
import { trip } from "../trip.js";

const csv = (trips, options) => buildLogbookCsv({ trips, language: "en-AU", ...options });
const lines = (text) => text.split("\n");
// The cells of a row without line breaks.
const cells = (row) =>
  [...row.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].map(([, cell]) => cell).slice(0, 15);

test("the export starts with the mark for UTF-8", () => {
  const bytes = Buffer.from(csv([trip({ notes: "Home ↔ Work" })]), "utf8");
  assert.equal(bytes.subarray(0, 3).toString("hex"), "efbbbf");
  assert.ok(bytes.toString("utf8").includes("Home ↔ Work"));
});

test("the totals have one decimal", () => {
  const trips = [
    trip({ id: "a", distance: 12.1 }),
    trip({ id: "b", distance: 7.1 }),
    trip({ id: "c", distance: 7, tripType: "personal" }),
  ];
  const summary = lines(csv(trips)).slice(3, 8);
  assert.deepEqual(summary, [
    '"Total Trips: 3"',
    '"Total Km: 26.2"',
    '"Business Km: 19.2"',
    '"Business Use: 73.28%"',
    "",
  ]);
});

test("a row has the readings, the distance and all texts", () => {
  const [row] = lines(
    csv([
      trip({
        from: 0,
        distance: 0,
        notes: 'He said "hi", then left',
        clientName: "Smith, Jones",
        registrationNumber: 'A"1',
        verificationStatus: "pending",
      }),
    ]),
  ).slice(-1);
  assert.deepEqual(cells(row), [
    '"10/02/2026"',
    '"08:00 am"',
    "0",
    '"10/02/2026"',
    '"08:30 am"',
    "0",
    "0",
    '"A""1"',
    "work",
    '"GPS"',
    '"Smith, Jones"',
    '"1 George St, Sydney"',
    '"2 Church St, Parramatta"',
    '"completed"',
    '"He said ""hi"", then left"',
  ]);
});

test("a text is never a formula", () => {
  const texts = ["=SUM(A1:A9)", "+61 400 000 000", "- parts pick up", "@home", " =1+1", "\t=1+1"];
  for (const text of texts) {
    const place = { latitude: 1, longitude: 1, address: text };
    const row = lines(
      csv([
        trip({ notes: text, clientName: text, registrationNumber: text, startLocation: place }),
      ]),
    ).at(-1);
    const found = cells(row).filter((cell) => cell.includes(text));
    assert.deepEqual(found, Array(4).fill(`"'${text}"`));
  }
  const coordinates = { latitude: -33.8688, longitude: 151.2093, address: "-33.8688°, 151.2093°" };
  assert.ok(csv([trip({ endLocation: coordinates })]).includes(',"-33.8688°, 151.2093°",'));
  assert.ok(csv([trip({ notes: "5 - 6 = 1" })]).endsWith(',"5 - 6 = 1"'));
});

test("converted readings are whole, their distance is not rounded away", () => {
  const converted = trip({ from: 28085.97, distance: 27.96 });
  converted.end.value = 28113.93;
  const row = cells(lines(csv([converted], { distanceUnit: "mi" })).at(-1));
  assert.deepEqual([row[2], row[5], row[6]], ["28086", "28114", "27.96"]);
});

test("the summary covers the period and the car, the rows follow the type filter too", () => {
  const trips = [
    trip({ id: "a", distance: 10 }),
    trip({ id: "b", distance: 30, tripType: "personal" }),
    trip({ id: "other car", registrationNumber: "VAN-2" }),
    trip({ id: "last year", hoursAgo: 24 * 300 }),
  ];
  const text = csv(trips, {
    filterType: "personal",
    vehicle: "CAR-1",
    startDate: "2025-07-01",
    endDate: "2026-02-10",
  });
  assert.deepEqual(lines(text).slice(1, 7), [
    '"Period: 01/07/2025 to 10/02/2026"',
    '"Vehicle: CAR-1"',
    '"Total Trips: 2"',
    '"Total Km: 40.0"',
    '"Business Km: 10.0"',
    '"Business Use: 25.00%"',
  ]);
  assert.equal(lines(text).length, 10, "one row");
  assert.equal(csv(trips, { startDate: "2027-01-01" }), null);
});

test("a client whose name mentions calibration keeps the kilometres", () => {
  const row = lines(csv([trip({ distance: 42, clientName: "A1 Calibration" })])).at(-1);
  assert.deepEqual([cells(row)[6], cells(row)[9]], ["42", '"GPS"']);
});
