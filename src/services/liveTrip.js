// What happens to a running trip besides its distance, see distance.js for that. A running trip has
// four fields that no saved trip has:
//
// lastFix         the last counted position
// driven          how far the car has gone since then
// tripTypeChosen  true when the driver has picked Work or Personal, so no rule changes it
// stop            { timestamp, distance, location, byCar } once the drive is over. The trip then
//                 waits until the driver saves it or drives on, or until the car starts the next
//                 one. byCar is true when the car has ended it, and not the driver.
import { isUnresolved } from "./addressRepair.js";
import { isExactPlace, lastStretch } from "./distance.js";
import { coordinateText } from "./geocoding.js";
import { classifyHomeWorkTrip, isNearPlace, loadHomeWorkConfig } from "./homeWork.js";

/** After this time, in milliseconds, a car can be somewhere else. */
export const FRESH = 30000;

// A drive that has stopped for less than this time, in milliseconds, goes on when the car connects
// again.
const SHORT_STOP = 60000;

/** A position of the phone as a place. The coordinates stand in for its address. */
export const placeOf = ({ latitude, longitude, accuracy, time }) => ({
  latitude,
  longitude,
  accuracy,
  timestamp: new Date(time).toISOString(),
  address: coordinateText(latitude, longitude),
});

/**
 * Notes that the drive is over at this time, where the phone is. Without a fix that is the last
 * known place.
 */
export const stopTrip = (trip, fix, unit, { time, byCar = false }) => {
  if (trip.stop) return trip;
  const lastKnown = fix ?? trip.lastFix;
  const distance = (trip.distance || 0) + lastStretch(trip, lastKnown, unit);
  const stop = {
    timestamp: new Date(time).toISOString(),
    distance: Math.round(distance * 10) / 10,
    location: lastKnown && placeOf(lastKnown),
    byCar,
  };
  return { ...trip, stop };
};

/** The driver goes on with a trip that had stopped. */
export const resumeTrip = ({ stop, ...trip }) => trip;

/**
 * Whether a new drive begins when a car connects after this trip has stopped. The car is the plate
 * in capital letters, or nothing when it is unknown.
 */
export const isNextDrive = ({ stop, registrationNumber }, car, time) =>
  time - Date.parse(stop.timestamp) > SHORT_STOP ||
  (!!car && car !== registrationNumber?.toUpperCase());

/**
 * The phone may find out where it is only after the drive has ended, for example when the app was
 * closed on the way. The first position after that belongs to the drive too.
 */
export const withLatePlace = (trip, fix, unit) => {
  if (!trip.stop) return trip;
  const { timestamp, location, byCar } = trip.stop;
  const time = Date.parse(timestamp);
  const isKnown = location && time - Date.parse(location.timestamp) <= FRESH;
  return isKnown || fix.time - time > FRESH
    ? trip
    : stopTrip(resumeTrip(trip), fix, unit, { time, byCar });
};

/** The car was only connected for a moment and did not move, for example to hear the radio. */
export const isFalseStart = ({ triggerSource, start, stop }) =>
  triggerSource === "bluetooth" &&
  stop.distance === 0 &&
  Date.parse(stop.timestamp) - Date.parse(start.timestamp) < SHORT_STOP;

/** A trip that the car has started at home is a private one, unless the driver has said otherwise. */
export const withHomeType = (trip) => {
  const { home, autoDetectHomeAsPersonal } = loadHomeWorkConfig();
  const isPrivate =
    trip.triggerSource === "bluetooth" &&
    !trip.tripTypeChosen &&
    autoDetectHomeAsPersonal &&
    isNearPlace(trip.startLocation, home);
  return isPrivate && trip.tripType !== "personal" ? { ...trip, tripType: "personal" } : trip;
};

/**
 * The car has connected while the driver was filling in the form for the same trip. What it has
 * recorded so far stays, and what the driver has entered counts.
 */
export const takeOverCarTrip = (running, entered) => {
  const place = isExactPlace(running.startLocation) ? running.startLocation : entered.startLocation;
  const { address } = entered.startLocation;
  const startLocation = isUnresolved(address) ? place : { ...place, address };
  return {
    ...running,
    ...entered,
    id: running.id,
    distance: running.distance,
    registrationNumber: entered.registrationNumber || running.registrationNumber,
    startLocation,
    start: { ...entered.start, timestamp: running.start.timestamp, location: startLocation },
  };
};

// "Acquiring GPS location..." and the like must not stay in the logbook.
const savedPlace = (place) => {
  if (!isUnresolved(place?.address)) return place;
  return place?.latitude
    ? { ...place, address: coordinateText(place.latitude, place.longitude) }
    : undefined;
};

/** A stopped trip as it goes into the logbook, when the driver changes nothing about it. */
export const completedTrip = ({ stop, ...trip }) => {
  const { distance, timestamp, location } = stop;
  const startLocation = savedPlace(trip.startLocation ?? trip.start.location);
  const rule = trip.tripTypeChosen ? {} : classifyHomeWorkTrip(startLocation, location);
  return {
    ...trip,
    status: "completed",
    tripType: rule.recommendedType || trip.tripType || "work",
    notes: trip.notes || rule.reason || "",
    distance,
    start: { ...trip.start, location: startLocation },
    startLocation,
    end: { value: Math.round(trip.start.value + distance), timestamp, location },
    endLocation: location,
  };
};

/** The trip without the fields that only a running one has. */
export const withoutLiveFields = ({ lastFix, driven, tripTypeChosen, stop, ...trip }) => trip;
