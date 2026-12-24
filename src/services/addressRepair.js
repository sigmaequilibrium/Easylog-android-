// A trip that ends without a connection is saved with coordinates or a placeholder instead of an
// address. This looks the addresses up later: after the start, and when there is a connection
// again. Only addresses that are still missing at that moment are filled in.
import { forgetFailedLookups, isCoordinates, reverseGeocode } from "./geocoding.js";

// The public map service allows about one request per second.
const PAUSE = 1100;

const MAX_FAILURES = 3;

// What the app itself writes while it does not know the address. Everything else stays.
const PLACEHOLDER =
  /^(acquiring|current location|getting gps|locating|resolving|start location|tracking gps)/i;

export const isUnresolved = (address) =>
  !address?.trim() || isCoordinates(address) || PLACEHOLDER.test(address.trim());

const placeKey = ({ latitude, longitude }) => `${latitude.toFixed(4)},${longitude.toFixed(4)}`;

// Where a trip starts or ends ("start" or "end"), if its address is missing.
const unresolvedPlace = (trip, end) => {
  const place = trip[`${end}Location`] || trip[end]?.location;
  return place?.latitude && place.longitude && isUnresolved(place.address) ? place : null;
};

// Every place without an address once, those of the newest trips first.
export const unresolvedPlaces = (trips) => {
  const newestFirst = [...trips].sort(
    (a, b) => new Date(b.start.timestamp) - new Date(a.start.timestamp),
  );
  const places = newestFirst
    .flatMap((trip) => [unresolvedPlace(trip, "start"), unresolvedPlace(trip, "end")])
    .filter(Boolean);
  return [...new Map(places.map((place) => [placeKey(place), place])).values()];
};

// The trips with this address wherever it was missing for this place.
export const withAddress = (trips, place, address) =>
  trips.map((trip) =>
    ["start", "end"].reduce((repaired, end) => {
      const known = unresolvedPlace(repaired, end);
      if (!known || placeKey(known) !== placeKey(place)) return repaired;
      const reading = repaired[end];
      return {
        ...repaired,
        [`${end}Location`]: { ...known, address },
        [end]: reading && { ...reading, location: { ...(reading.location || known), address } },
      };
    }, trip),
  );

// Looks the addresses of these places up, one after another, and writes them into the trips.
// Gives up when no service answers. change is the function that changes the logbook.
export const lookUpPlaces = async (places, change, isStopped = () => false) => {
  let failures = 0;
  for (const [i, place] of places.entries()) {
    if (i > 0) await new Promise((resolve) => setTimeout(resolve, PAUSE));
    const address = await reverseGeocode(place.latitude, place.longitude);
    if (isStopped()) return;
    if (isUnresolved(address)) {
      failures += 1;
      if (failures === MAX_FAILURES) return;
    } else {
      failures = 0;
      change(({ trips }) => ({ trips: withAddress(trips, place, address) }), { snapshot: "none" });
    }
  }
};

// Starts looking addresses up. Gives the function that stops it.
export const repairAddresses = (logbook) => {
  let isRunning = false;
  let isStopped = false;
  const run = async () => {
    if (isRunning || document.hidden || !navigator.onLine) return;
    isRunning = true;
    const places = unresolvedPlaces(logbook.getState().trips);
    await lookUpPlaces(places, logbook.change, () => isStopped);
    isRunning = false;
  };
  const onOnline = () => {
    forgetFailedLookups();
    run();
  };
  const timer = setTimeout(run, 1500);
  window.addEventListener("online", onOnline);
  document.addEventListener("visibilitychange", run);
  return () => {
    isStopped = true;
    clearTimeout(timer);
    window.removeEventListener("online", onOnline);
    document.removeEventListener("visibilitychange", run);
  };
};
