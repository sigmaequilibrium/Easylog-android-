import assert from "node:assert/strict";
import { test } from "node:test";
import { matchVehicleForDevice, renameVehicleInConfig } from "../../src/services/bluetooth.js";

const device = (vehicleReg, deviceName = "", deviceMacAddress = "") => ({
  vehicleReg,
  deviceName,
  deviceMacAddress,
  defaultTripType: "work",
  autoEndTrip: true,
});
const van = device("VAN-1", "Toyota Touch 2", "28:56:5A:11:42:F1");
const config = {
  enabled: true,
  ...van,
  vehicleMappings: [van, device("CAR-2", "Mazda"), device("CAR-3")],
};
const carOf = (name, mac) => matchVehicleForDevice(name, config, mac).matchedMapping?.vehicleReg;

test("a device belongs to the car it is allocated to, by its address or its name", () => {
  assert.equal(carOf("Renamed", "28:56:5a:11:42:f1"), "VAN-1");
  assert.equal(carOf("28:56:5A:11:42:F1"), "VAN-1");
  assert.equal(carOf("toyota touch 2"), "VAN-1");
  assert.equal(carOf("My Mazda CX-5"), "CAR-2");
});

test("any other device belongs to no car", () => {
  for (const [name, mac] of [
    ["JBL Flip 5", "00:11:22:33:44:55"],
    ["to"],
    ["a"],
    ["Unknown Car Device"],
    ["", "00:11:22:33:44:55"],
  ]) {
    assert.equal(carOf(name, mac), undefined, `${name} ${mac}`);
  }
  assert.equal(matchVehicleForDevice("JBL Flip 5", {}, null).matchedMapping, undefined);
});

test("a car keeps its device when it gets another plate", () => {
  const renamed = renameVehicleInConfig(config, "VAN-1", "NEW-1");
  assert.equal(renamed.vehicleReg, "NEW-1");
  assert.equal(matchVehicleForDevice("Toyota Touch 2", renamed).vehicleReg, "NEW-1");
  assert.deepEqual(renamed.vehicleMappings.slice(1), config.vehicleMappings.slice(1));
  assert.equal(renameVehicleInConfig(config, "OTHER", "NEW-1"), config);
  assert.deepEqual(renameVehicleInConfig({ vehicleReg: "VAN-1" }, "VAN-1", "NEW-1"), {
    vehicleReg: "NEW-1",
    vehicleMappings: [],
  });
});

test("two cars that become one keep both devices", () => {
  const plates = (from, to) =>
    renameVehicleInConfig(config, from, to).vehicleMappings.map((e) => [
      e.vehicleReg,
      e.deviceName,
    ]);
  assert.deepEqual(plates("VAN-1", "CAR-2"), [
    ["CAR-2", "Toyota Touch 2"],
    ["CAR-2", "Mazda"],
    ["CAR-3", ""],
  ]);
  assert.deepEqual(plates("CAR-3", "CAR-2"), [
    ["VAN-1", "Toyota Touch 2"],
    ["CAR-2", "Mazda"],
  ]);
});
