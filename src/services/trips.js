import { withoutSamples } from "./sampleTrips.js";

const TEXT_FIELDS = ["status", "tripType", "notes", "clientName", "registrationNumber"];

export const isObject = (value) =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isText = (value) => value == null || typeof value === "string";

const isNumber = (value) => value == null || Number.isFinite(value);

const isPlace = (place) =>
  place == null ||
  (typeof place === "object" &&
    isText(place.address) &&
    isNumber(place.latitude) &&
    isNumber(place.longitude));

export const isReading = (reading) =>
  Number.isFinite(reading?.value) &&
  !Number.isNaN(Date.parse(reading.timestamp)) &&
  isText(reading.imageUrl) &&
  isPlace(reading.location);

const isPoint = (point) =>
  Array.isArray(point) && point.length > 1 && point.slice(0, 2).every(Number.isFinite);

const isRoute = (route) => route == null || (Array.isArray(route) && route.every(isPoint));

// Whether the app can show and count the trip as it is.
const isTrip = (trip) =>
  typeof trip?.id === "string" &&
  trip.id !== "" &&
  isReading(trip.start) &&
  (trip.end == null || isReading(trip.end)) &&
  isNumber(trip.distance) &&
  isPlace(trip.startLocation) &&
  isPlace(trip.endLocation) &&
  isRoute(trip.routeCoordinates) &&
  TEXT_FIELDS.every((field) => isText(trip[field]));

const toNumber = (value) => {
  const number = typeof value === "string" ? parseFloat(value) : value;
  return Number.isFinite(number) ? number : undefined;
};

const toText = (value) => {
  if (typeof value === "number") return String(value);
  return isText(value) ? value : undefined;
};

const toTime = (value) => {
  const time = new Date(value ?? NaN);
  return Number.isNaN(time.getTime()) ? undefined : time.toISOString();
};

const toPlace = (place) =>
  isObject(place)
    ? {
        ...place,
        latitude: toNumber(place.latitude),
        longitude: toNumber(place.longitude),
        address: toText(place.address),
      }
    : undefined;

// Puts single fields right, so that one of them does not cost the whole trip. A reading without a
// number or a time gets it from the other reading.
const repairTrip = (trip) => {
  if (!isObject(trip) || !isObject(trip.start)) return null;
  const { start } = trip;
  const end = isObject(trip.end) ? trip.end : {};
  const distance = toNumber(trip.distance);
  const wholeDistance = Math.round(distance ?? 0);
  const endValue = toNumber(end.value);
  const endTime = toTime(end.timestamp);
  const startValue = toNumber(start.value) ?? endValue - wholeDistance;
  const startTime = toTime(start.timestamp) ?? endTime;
  if (Number.isNaN(startValue) || !startTime) return null;
  const hasEnded = endValue !== undefined || endTime !== undefined;
  const reading = (known, value, timestamp) => ({
    ...known,
    value,
    timestamp,
    imageUrl: toText(known.imageUrl),
    location: toPlace(known.location),
  });
  return {
    ...trip,
    ...Object.fromEntries(TEXT_FIELDS.map((field) => [field, toText(trip[field])])),
    id: toText(trip.id) || `trip-${startTime}-${startValue}`,
    start: reading(start, startValue, startTime),
    end: hasEnded
      ? reading(end, endValue ?? startValue + wholeDistance, endTime ?? startTime)
      : undefined,
    distance,
    startLocation: toPlace(trip.startLocation),
    endLocation: toPlace(trip.endLocation),
    routeCoordinates: Array.isArray(trip.routeCoordinates)
      ? trip.routeCoordinates.filter(isPoint)
      : undefined,
  };
};

// A trip from the storage or a file in a form that the app can use, or null when it is no trip.
export const readTrip = (entry) => (isTrip(entry) ? entry : repairTrip(entry));

// Every trip once. Earlier versions could save a running trip early and then again when it was
// finished: the finished one stays.
export const tidyTrips = (trips) => {
  const byId = new Map();
  for (const trip of trips.map(readTrip).filter(Boolean)) {
    const known = byId.get(trip.id);
    if (!known || (!known.end && trip.end)) byId.set(trip.id, trip);
  }
  return withoutSamples([...byId.values()]);
};

export const photosOf = (trip) => [trip.start.imageUrl, trip.end?.imageUrl].filter(Boolean);

// The trip with other photos: change(photo, "start" or "end") gives the one to use.
const withPhotos = (trip, change) => ({
  ...trip,
  start: { ...trip.start, imageUrl: change(trip.start.imageUrl, "start") },
  end: trip.end && { ...trip.end, imageUrl: change(trip.end.imageUrl, "end") },
});

export const withoutPhotos = (trip) => withPhotos(trip, () => undefined);

// Keeps only the photos in the given list.
export const withKnownPhotos = (trip, known) =>
  photosOf(trip).every((photo) => known.includes(photo))
    ? trip
    : withPhotos(trip, (photo) => (known.includes(photo) ? photo : undefined));

// Fills in the photos that a backup lacks from another copy of the same trip.
export const withPhotosFrom = (trip, copy) =>
  copy ? withPhotos(trip, (photo, end) => photo || copy[end]?.imageUrl) : trip;
