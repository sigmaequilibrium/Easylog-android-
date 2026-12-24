// What the trip editor shows, and how the edits get into the trip.
import { newId } from "../utils/id.js";
import { parseOdometer } from "../utils/odometer.js";

// A time in whole minutes where the user is, as a date field has it.
const toFieldTime = (timestamp) => {
  const time = new Date(timestamp);
  return new Date(time.getTime() - time.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

const toFieldReading = (reading) => (reading ? Math.round(reading.value).toString() : "");

// The fields for a trip, or the empty ones for a new trip.
export const tripToForm = (trip, vehicles = []) => {
  const now = new Date();
  const onlyVehicle = vehicles.length === 1 ? vehicles[0] : "";
  return {
    startOdometer: toFieldReading(trip?.start),
    startTime: toFieldTime(trip?.start.timestamp ?? now),
    startPhoto: trip?.start.imageUrl,
    endOdometer: toFieldReading(trip?.end),
    endTime: toFieldTime(trip?.end?.timestamp ?? now),
    endPhoto: trip?.end?.imageUrl,
    clientName: trip?.clientName || "",
    notes: trip?.notes || "",
    tripType: trip?.tripType || "work",
    registrationNumber: trip ? trip.registrationNumber || "" : onlyVehicle,
    isVerified: trip?.verificationStatus !== "pending",
  };
};

const gapOf = (trip) => (trip?.end ? trip.end.value - trip.start.value : undefined);

/**
 * Puts the edits into the trip and gives { trip }, or { error } with a text for the user.
 *
 * opened  the trip as it was when the editor opened, nothing for a new one
 * newest  the same trip as it is now
 *
 * Only what the user changed is written. The fields have no seconds and no decimals, so an
 * untouched one keeps its exact value.
 */
export const formToTrip = (form, opened, newest = opened) => {
  const shown = opened && tripToForm(opened);
  const isTouched = (field) => !shown || form[field] !== shown[field];

  const readingOf = (end) => {
    const known = newest?.[end];
    const value = isTouched(`${end}Odometer`)
      ? parseOdometer(form[`${end}Odometer`])
      : known?.value;
    if (value === undefined || Number.isNaN(value)) return undefined;
    const time = form[`${end}Time`] ? new Date(form[`${end}Time`]) : new Date();
    return {
      ...known,
      value,
      timestamp: known && !isTouched(`${end}Time`) ? known.timestamp : time.toISOString(),
      imageUrl: isTouched(`${end}Photo`) ? form[`${end}Photo`] : known?.imageUrl,
    };
  };

  const start = readingOf("start");
  if (!start) return { error: "Start odometer value is required." };
  const end = readingOf("end");
  const trip = {
    ...newest,
    id: newest?.id || newId(),
    status: end ? "completed" : "active",
    verificationStatus: end && (form.isVerified ? "verified" : "pending"),
    start,
    end,
  };
  for (const field of ["clientName", "notes", "tripType", "registrationNumber"]) {
    if (isTouched(field)) trip[field] = form[field];
  }
  // The tracked distance is more exact than the readings. It stays while they are as far apart as
  // before.
  const gap = gapOf(trip);
  if (gap !== gapOf(newest)) {
    // The dashboard can show less than the logbook at a calibration.
    if (gap < 0 && !trip.isCalibration) {
      return { error: "End odometer cannot be less than start odometer." };
    }
    trip.distance = gap === undefined ? undefined : Math.max(0, Math.round(gap * 100) / 100);
    if (trip.isCalibration) trip.calibrationDrift = gap;
  }
  return { trip };
};
