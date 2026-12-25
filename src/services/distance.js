// How far a running trip has gone. driveDistance.js counts the positions of the phone. Here the
// result goes into the trip: into its distance, in the unit of the logbook, and into `drive`, which
// is all that the counting needs to go on from there after a reload.
import { atEnd, countFix, lastOf, MAX_ERROR, NO_FIXES } from "./driveDistance.js";
import { isPlaceholderAddress } from "./geocoding.js";

const inUnit = (km, unit) => (unit === "mi" ? km / 1.609344 : km);

/** True for a position that is good enough for the start, the end and the distance of a trip. */
export const isExactPlace = (place) =>
  !!place?.latitude && !!place.longitude && (place.accuracy ?? 0) <= MAX_ERROR;

/** The last position of a running trip, or undefined when the phone has reported none yet. */
export const lastFixOf = ({ drive }) => drive && lastOf(drive);

// Without an exact start point, the first exact position is the start. An address without
// coordinates was typed by the driver and stays.
const withStartPoint = (trip, { latitude, longitude, accuracy, time }) => {
  const known = trip.startLocation ?? trip.start.location;
  if (trip.distance || isExactPlace(known)) return trip;
  const isTyped = !known?.latitude && !isPlaceholderAddress(known?.address);
  const startLocation = {
    latitude,
    longitude,
    accuracy,
    timestamp: new Date(time).toISOString(),
    address: isTyped ? known.address : "Resolving start address...",
  };
  return { ...trip, startLocation, start: { ...trip.start, location: startLocation } };
};

// The drive so far. It begins at the start of the trip. A trip that an earlier version of the app
// has counted goes on from the next position.
const driveOf = ({ drive, distance, startLocation, start }) => {
  if (drive) return drive;
  if (distance) return { ...NO_FIXES, km: 0, counted: null };
  const { latitude, longitude, accuracy, timestamp } = startLocation ?? start.location;
  const time = Date.parse(timestamp ?? start.timestamp);
  return { ...NO_FIXES, km: 0, counted: { latitude, longitude, accuracy, time, km: 0 } };
};

/**
 * Adds a position of the phone to a running trip. Returns the same trip when nothing changes.
 *
 * fix   { latitude, longitude, accuracy, speed, time } in metres, metres per second and
 *       milliseconds, the speed can be missing
 * unit  the unit of the trip's distance, "km" or "mi"
 */
export const addFix = (trip, fix, unit) => {
  if (!isExactPlace(fix)) return trip;
  const started = withStartPoint(trip, fix);
  const before = driveOf(started);
  const drive = countFix(before, fix);
  if (drive === before) return started;
  const distance = (started.distance || 0) + inUnit(drive.km - before.km, unit);
  return { ...started, drive, distance };
};

/** How far a running trip has gone when it ends at this position. Without one, at the last one. */
export const distanceAt = (trip, fix, unit) => {
  const { distance, drive } = fix ? addFix(trip, fix, unit) : trip;
  return (distance || 0) + (drive ? inUnit(atEnd(drive).km - drive.km, unit) : 0);
};
