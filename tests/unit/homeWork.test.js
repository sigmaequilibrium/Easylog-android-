import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { containsWords, isSameAddress, isStreetAddress } from "../../src/services/addressMatch.js";
import { classifyHomeWorkTrip, isNearPlace } from "../../src/services/homeWork.js";
import { useStorage } from "./storage.js";

const at = (address, latitude, longitude) => ({ address, latitude, longitude });
const city = at("George Street, Sydney", -33.8688, 151.2093);
const home = {
  name: "Home",
  address: "14, King Street, Sydney",
  latitude: -33.8925,
  longitude: 151.1855,
  radiusMeters: 250,
};
const work = { name: "Office / Work", address: "", latitude: null, longitude: null };
const rules = { home, work, autoDetectHomeAsPersonal: true, autoDetectWorkAsBusiness: true };

beforeEach(() => useStorage());

test("without a saved home, no street or suburb counts as home or work", () => {
  for (const address of [
    "Homebush Bay Drive, Sydney",
    "Home Street, Orange",
    "Post Office Lane, Ryde",
    "Residence Road, Parramatta",
  ]) {
    const { recommendedType } = classifyHomeWorkTrip(city, at(address, -33.8466, 151.079));
    assert.equal(recommendedType, null, address);
  }
});

test("with coordinates on both sides the distance decides, not the name of the street", () => {
  const sameName = at("King Street, Sydney", -33.8697, 151.2065);
  assert.equal(classifyHomeWorkTrip(city, sameName, rules).recommendedType, null);
  const aroundTheCorner = at("Wilson Street, Newtown", -33.8934, 151.1855);
  assert.equal(classifyHomeWorkTrip(city, aroundTheCorner, rules).recommendedType, "personal");
});

test("a place without coordinates is home when its address names the same house", () => {
  const typed = (address) => isNearPlace(at(address, 0, 0), home);
  assert.equal(typed("14 King St"), true);
  assert.equal(typed("14 king street, sydney NSW 2000"), true);
  assert.equal(typed("King Street, Sydney"), false);
  assert.equal(typed("114 King St, Sydney"), false);
  assert.equal(typed("14 King St, Newcastle"), false);
  assert.equal(typed("Sydney"), false);
  assert.equal(typed("Acquiring GPS location..."), false);
});

test("a driver can write Home or Office instead of an address", () => {
  const { recommendedType, isCommute } = classifyHomeWorkTrip(
    at(" Home ", 0, 0),
    at("office", 0, 0),
  );
  assert.equal(recommendedType, "personal");
  assert.equal(isCommute, true);
});

test("addresses of different services are compared by house, street and suburb", () => {
  const same = [
    ["14 King St, Rockdale NSW 2216", "14, King Street, Rockdale, Sydney, New South Wales"],
    ["3/14 king street rockdale", "14 King St, Rockdale"],
    ["12-14 King St", "14 King Street, Rockdale"],
    ["St Georges Terrace, Perth", "St Georges Tce, Perth WA"],
    ["Bondi Beach", "Bondi Beach, NSW"],
  ];
  const different = [
    ["14 King St, Rockdale", "14 King St, Newtown"],
    ["14 King St 2216", "14 King St 2042"],
    ["4 King St, Rockdale", "14 King St, Rockdale"],
    ["King St", "King Rd"],
    ["Bondi", "Bondi Beach"],
    ["", ""],
  ];
  for (const [a, b] of same) assert.ok(isSameAddress(a, b) && isSameAddress(b, a), `${a} = ${b}`);
  for (const [a, b] of different) assert.ok(!isSameAddress(a, b), `${a} is not ${b}`);
});

test("words are only found as whole words", () => {
  assert.equal(containsWords("Bunnings Warehouse, Alexandria", "bunnings"), true);
  assert.equal(containsWords("Homebush Bay Drive", "home"), false);
  assert.equal(containsWords("88 Station Street", "8 Station St"), false);
  assert.equal(containsWords("Anything", ""), false);
});

test("a street address is told from the name of a place", () => {
  assert.equal(isStreetAddress("Park Street, Sydney"), true);
  assert.equal(isStreetAddress("12 The Mall, Bankstown"), true);
  assert.equal(isStreetAddress("Bondi Beach, Sydney"), false);
});
