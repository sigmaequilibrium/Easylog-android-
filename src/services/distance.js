// Counts how far a running trip has gone, one position of the phone after another.
//
// No position is exact: a parked phone reports another place every second. So the trip keeps the
// last counted position as `lastFix`, and the next one counts when it is farther away than noise
// can explain. The way is always measured from the last counted position. So nothing gets lost at
// a red light, in a tunnel or while the app is closed, and nothing counts twice. Nothing is
// rounded here either, as small errors would add up.
import { isPlaceholderAddress } from "./geocoding.js";
import { haversineDistance } from "./location.js";

// In metres. Rougher positions come from the mobile network or the internet address.
const MAX_ERROR = 100;

// In metres per second. A slower car stops, waits or creeps along, and noise is most of what moves.
const SLOW = 10 / 3.6;

const wayBetween = (from, to, unit) =>
  haversineDistance(from.latitude, from.longitude, to.latitude, to.longitude, unit);

// What the way between two positions can be when nothing has moved, in metres.
const errorOf = (from, to) => Math.max(from.accuracy ?? 0, to.accuracy ?? 0);

/** True for a position that is good enough for the start, the end and the distance of a trip. */
export const isExactPlace = (place) =>
  !!place?.latitude && !!place.longitude && (place.accuracy ?? 0) <= MAX_ERROR;

// How far away the next position has to be, in metres. The accuracy that a phone reports is no
// limit, some positions are farther off. Longer steps at speed keep the noise small.
const stepFor = (speed, error) =>
  speed < SLOW ? Math.max(50, 4 * error) : Math.max(20, 2.5 * error, Math.min(40, 2.5 * speed));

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

// Undefined for a trip that an earlier version of the app has counted.
const lastCounted = ({ lastFix, distance, startLocation, start }) => {
  if (lastFix || distance) return lastFix;
  const place = startLocation ?? start.location;
  return { ...place, time: Date.parse(place.timestamp ?? start.timestamp) };
};

/**
 * Adds a position of the phone to a running trip. Returns the same trip when nothing changes.
 *
 * fix   { latitude, longitude, accuracy, speed, time } in metres, metres per second and
 *       milliseconds, the speed can be missing
 * unit  the unit of the trip's distance, "km" or "mi"
 */
export const addFix = (trip, { speed, ...fix }, unit) => {
  if (!isExactPlace(fix)) return trip;
  const started = withStartPoint(trip, fix);
  const from = lastCounted(started);
  if (!from) return { ...started, lastFix: fix };
  const metres = wayBetween(from, fix, "km") * 1000;
  const seconds = Math.max(1, (fix.time - from.time) / 1000) || 1;
  const error = errorOf(from, fix);
  // Some phones report no speed, or always 0. Then the way since the last counted position tells.
  if (metres >= stepFor(Math.max(speed || 0, metres / seconds), error)) {
    const distance = (started.distance || 0) + wayBetween(from, fix, unit);
    return { ...started, distance, lastFix: fix };
  }
  // The trip has not moved yet, and this position tells better where the way begins.
  if (!started.distance && fix.accuracy < error / 2 && metres <= error) {
    return { ...started, lastFix: fix };
  }
  return started;
};

/**
 * The way from the last counted position to the end of the drive. As the car has stopped there, it
 * counts even when it is shorter than a step.
 */
export const lastStretch = ({ distance, lastFix }, end, unit) => {
  if (!distance || !lastFix || !end) return 0;
  const isNoise = wayBetween(lastFix, end, "km") * 1000 <= errorOf(lastFix, end);
  return isNoise ? 0 : wayBetween(lastFix, end, unit);
};
