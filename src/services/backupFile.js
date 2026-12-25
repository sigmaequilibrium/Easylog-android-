// The backup files: writing them, checking them and working out what a restored one changes.
import {
  ACTIVE_TRIP_KEY,
  BACKUPS_KEY,
  GEMINI_KEY,
  OWN_DATA_KEY,
  READINGS_KEY,
  TRIPS_KEY,
  UNIT_KEY,
  VEHICLES_KEY,
} from "../constants/storageKeys.js";
import { convertReadings, convertTrip } from "../utils/units.js";
import { lastFixOf } from "./distance.js";
import { stopTrip } from "./liveTrip.js";
import { lastReadings, tidyReadings } from "./readings.js";
import { SAMPLE_VEHICLES } from "./sampleTrips.js";
import { isObject, photosOf, readTrip, tidyTrips, withPhotosFrom } from "./trips.js";

// The logbook itself is in the file anyway, the key for Gemini is a secret.
const NOT_A_SETTING = [
  TRIPS_KEY,
  ACTIVE_TRIP_KEY,
  VEHICLES_KEY,
  READINGS_KEY,
  BACKUPS_KEY,
  UNIT_KEY,
  OWN_DATA_KEY,
  GEMINI_KEY,
  "snaplog_trips",
  "snaplog_active_trip",
  "snaplog_vehicles",
  "snaplog_backups",
  "snaplog_unit",
];

const isSetting = (key) => /^(easylog|snaplog)_/.test(key) && !NOT_A_SETTING.includes(key);

// Everything else the app has stored: Bluetooth, home and work, calibration and so on.
export const readSettings = (storage) =>
  Object.fromEntries(
    Array.from({ length: storage.length }, (_, i) => storage.key(i))
      .filter(isSetting)
      .map((key) => [key, storage.getItem(key)]),
  );

// Files without a version are from before the unit was checked and may hold the sample cars.
export const createBackup = ({ trips, activeTrip, vehicles, readings, unit }, settings) => ({
  version: 2,
  timestamp: new Date().toISOString(),
  history: trips,
  activeTrip,
  settings: { vehicles, readings, distanceUnit: unit, ...(settings && { stored: settings }) },
});

/**
 * Checks the content of a backup file. Gives null when it is not one, or when a single entry is
 * not a trip. Older files are only a list of trips and do not say which unit they use.
 */
export const readBackup = (content) => {
  const file = Array.isArray(content) ? { history: content } : content;
  if (!isObject(file)) return null;
  const history = file.history ?? [];
  if (!Array.isArray(history) || !history.every(readTrip)) return null;
  if (file.activeTrip && !readTrip(file.activeTrip)) return null;
  const settings = isObject(file.settings) ? file.settings : null;
  if (history.length === 0 && !file.activeTrip && !(settings && "history" in file)) return null;
  const stored = Object.entries(isObject(settings?.stored) ? settings.stored : {}).filter(
    ([key, text]) => isSetting(key) && typeof text === "string",
  );
  return {
    timestamp: Number.isNaN(Date.parse(file.timestamp)) ? null : file.timestamp,
    trips: tidyTrips(history),
    activeTrip: readTrip(file.activeTrip),
    vehicles: (Array.isArray(settings?.vehicles) ? settings.vehicles : []).filter(
      (plate) =>
        typeof plate === "string" &&
        plate.trim() !== "" &&
        (file.version >= 2 || !SAMPLE_VEHICLES.includes(plate)),
    ),
    readings: tidyReadings(settings?.readings),
    unit: ["km", "mi"].includes(settings?.distanceUnit) ? settings.distanceUnit : null,
    settings: stored.length > 0 ? Object.fromEntries(stored) : null,
  };
};

// A drive that was recorded when the backup was made is over by now, and what has been driven since
// does not belong to it. So it stops where it was, and the driver can save it or drive on.
const stopThen = ({ activeTrip, timestamp }, unit) => {
  if (activeTrip?.trackingMode !== "gps") return activeTrip;
  const time = lastFixOf(activeTrip)?.time ?? Date.parse(timestamp ?? activeTrip.start.timestamp);
  return stopTrip(activeTrip, null, unit, { time });
};

// The trip that was running when the backup was made, as it has ended since then.
const finishedSince = (log, { activeTrip }) =>
  log.trips.find(({ id, end }) => id === activeTrip?.id && end);

/**
 * The parts of the logbook that change when a checked backup is restored. Its trips replace the
 * current ones and bring their unit along. What the backup does not have stays: photos, the
 * running trip, the end of a trip that was running then, cars and their last odometer readings,
 * and every trip when it holds none.
 */
export const restoreBackup = (log, backup) => {
  const unit = backup.unit ?? log.unit;
  const convert = (trip) => convertTrip(trip, log.unit, unit);
  const mine = new Map([...log.trips, log.activeTrip].map((trip) => [trip?.id, trip]));
  const finished = finishedSince(log, backup);
  const restored = backup.trips.map((trip) => withPhotosFrom(trip, mine.get(trip.id)));
  if (finished) restored.unshift(convert(finished));
  let activeTrip = finished ? null : stopThen(backup, unit);
  if (log.activeTrip) activeTrip = convert(log.activeTrip);
  return {
    unit,
    trips: backup.trips.length > 0 ? restored : log.trips.map(convert),
    activeTrip,
    vehicles: [...new Set([...log.vehicles, ...backup.vehicles])].sort(),
    readings: { ...backup.readings, ...convertReadings(lastReadings(log), log.unit, unit) },
  };
};

const countOf = (trips) => {
  if (trips.length === 0) return "no trips";
  return trips.length === 1 ? "1 trip" : `${trips.length} trips`;
};

// What becomes of the trip that was running when the backup was made.
const describeRunningTrip = (log, backup) => {
  const { activeTrip } = backup;
  if (!activeTrip || activeTrip.id === log.activeTrip?.id) return null;
  if (finishedSince(log, backup)) {
    return "A trip that was still running in the backup has ended since then. It stays as it is now.";
  }
  if (log.activeTrip) return "The running trip in the backup is left out.";
  return activeTrip.trackingMode === "gps"
    ? "The backup also has a running trip. It ends where it was then, and you can review it."
    : "The backup also has a running trip. It goes on.";
};

// What the user has to know before the backup is restored, one sentence or two per line.
export const describeRestore = (log, backup) => {
  const ids = new Set(backup.trips.map(({ id }) => id));
  const withLostPhotos = log.trips.filter((trip) => photosOf(trip).length > 0 && !ids.has(trip.id));
  const savedOn = backup.timestamp
    ? `, saved on ${new Date(backup.timestamp).toLocaleString()}`
    : "";
  const nameOf = (unit) => (unit === "mi" ? "miles" : "kilometers");
  const replaces = backup.trips.length > 0 && log.trips.length > 0;
  return [
    `In your logbook now: ${countOf(log.trips)}.`,
    `In the backup: ${countOf(backup.trips)}${savedOn}.`,
    replaces &&
      "The backup replaces your current trips. A snapshot of them is taken first, without photos.",
    replaces &&
      withLostPhotos.length > 0 &&
      `Not in the backup: ${countOf(withLostPhotos)} with photos. These photos will be lost.`,
    backup.trips.length === 0 && log.trips.length > 0 && "Your current trips stay.",
    log.activeTrip && "The running trip goes on.",
    describeRunningTrip(log, backup),
    !backup.unit &&
      `The file does not say its unit. Its numbers will count as ${nameOf(log.unit)}.`,
    backup.unit &&
      backup.unit !== log.unit &&
      `The backup is in ${nameOf(backup.unit)}. The app switches to ${nameOf(backup.unit)}.`,
    backup.settings &&
      "The settings in the file replace yours, such as Bluetooth, home and work and calibration.",
  ].filter(Boolean);
};
