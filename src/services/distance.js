// Counts how far a running trip has gone, one position of the phone after another.
//
// No position is exact: a parked phone reports another place every second. So the trip keeps the
// last counted position as `lastFix`, and the next one counts when it is farther away than noise
// can explain. The way is always measured from the last counted position. So nothing gets lost at
// a red light, in a tunnel or while the app is closed, and nothing counts twice. Nothing is
// rounded here either, as small errors would add up.
//
// The line between two counted positions cuts the bends of the road. So the trip also keeps in
// `driven` how far the car has gone since the last counted position: by the speed that the phone
// reports, and from one position to the next. When both are clearly longer than the line, the road
// counts and not the line.
import { isPlaceholderAddress } from "./geocoding.js";
import { haversineDistance } from "./location.js";

// In metres. Rougher positions come from the mobile network or the internet address.
const MAX_ERROR = 100;

// In metres per second. A slower car stops, waits or creeps along, and noise is most of what moves.
const SLOW = 10 / 3.6;

const metresBetween = (from, to) =>
  haversineDistance(from.latitude, from.longitude, to.latitude, to.longitude) * 1000;

const inUnit = (metres, unit) => metres / (unit === "mi" ? 1609.344 : 1000);

// What the way between two positions can be when nothing has moved, in metres.
const errorOf = (from, to) => Math.max(from.accuracy ?? 0, to.accuracy ?? 0);

/** True for a position that is good enough for the start, the end and the distance of a trip. */
export const isExactPlace = (place) =>
  !!place?.latitude && !!place.longitude && (place.accuracy ?? 0) <= MAX_ERROR;

// How far away the next position has to be, in metres. The accuracy that a phone reports is no
// limit, some positions are farther off. Longer steps keep the noise small. Some phones report no
// speed, or always 0. Then the way since the last counted position tells how fast the car is, and
// the steps get shorter in a slow bend.
const stepFor = (speed, wayPerSecond, error) => {
  if (speed >= SLOW) return Math.max(30, 2.5 * error);
  if (wayPerSecond < SLOW) return Math.max(50, 4 * error);
  return Math.max(20, 2.5 * error, Math.min(40, 2.5 * wayPerSecond));
};

// Adds the way to this position to `driven`, in metres: `bySpeed` and `byPlaces`. `last` is the
// newest position while the car is at speed. Slower than that, nothing is added.
const driveOn = (driven, fix) => {
  const { bySpeed = 0, byPlaces = 0, last } = driven ?? {};
  const speed = last ? (last.speed + fix.speed) / 2 : fix.speed;
  if (!(speed >= SLOW)) return last ? { bySpeed, byPlaces } : driven;
  if (!last) return { bySpeed, byPlaces, last: fix };
  return {
    bySpeed: bySpeed + (speed * (fix.time - last.time)) / 1000,
    byPlaces: byPlaces + metresBetween(last, fix),
    last: fix,
  };
};

// The way between two counted positions, in metres: the line, or the road when there was a bend. A
// speed can be late or wrong, and positions jump. So the shorter one of the two that `driven` has
// is the road, and it counts only when noise cannot explain that it is longer than the line.
const wayBetween = (from, to, driven) => {
  const line = metresBetween(from, to);
  const road = Math.min(driven?.bySpeed ?? 0, driven?.byPlaces ?? 0);
  return road - line > Math.max(5, 0.4 * errorOf(from, to)) ? road : line;
};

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
  const next = { ...started, lastFix: fix, driven: driveOn(null, { ...fix, speed }) };
  if (!from) return next;
  const metres = metresBetween(from, fix);
  const seconds = Math.max(1, (fix.time - from.time) / 1000) || 1;
  const error = errorOf(from, fix);
  const driven = driveOn(started.driven, { ...fix, speed });
  if (metres >= stepFor(speed, metres / seconds, error)) {
    const way = inUnit(wayBetween(from, fix, driven), unit);
    return { ...next, distance: (started.distance || 0) + way };
  }
  // The trip has not moved yet, and this position tells better where the way begins.
  if (!started.distance && fix.accuracy < error / 2 && metres <= error) return next;
  return driven === started.driven ? started : { ...started, driven };
};

/**
 * The way from the last counted position to the end of the drive. As the car has stopped there, it
 * counts even when it is shorter than a step.
 */
export const lastStretch = ({ distance, lastFix, driven }, end, unit) => {
  if (!distance || !lastFix || !end) return 0;
  const way = wayBetween(lastFix, end, driven);
  return way <= errorOf(lastFix, end) ? 0 : inUnit(way, unit);
};
