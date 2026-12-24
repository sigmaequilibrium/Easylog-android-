// The backup files: writing them, checking them and working out what a restored one changes.
import {
  ACTIVE_TRIP_KEY,
  BACKUPS_KEY,
  GEMINI_KEY,
  OWN_DATA_KEY,
  TRIPS_KEY,
  UNIT_KEY,
  VEHICLES_KEY,
} from "../constants/storageKeys.js";
import { convertTrip } from "../utils/units.js";
import { SAMPLE_VEHICLES } from "./sampleTrips.js";
import { isObject, photosOf, readTrip, tidyTrips, withPhotosFrom } from "./trips.js";

// The logbook itself is in the file anyway, the key for Gemini is a secret.
const NOT_A_SETTING = [
  TRIPS_KEY,
  ACTIVE_TRIP_KEY,
  VEHICLES_KEY,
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
export const createBackup = ({ trips, activeTrip, vehicles, unit }, settings) => ({
  version: 2,
  timestamp: new Date().toISOString(),
  history: trips,
  activeTrip,
  settings: { vehicles, distanceUnit: unit, ...(settings && { stored: settings }) },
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
    unit: ["km", "mi"].includes(settings?.distanceUnit) ? settings.distanceUnit : null,
    settings: stored.length > 0 ? Object.fromEntries(stored) : null,
  };
};

/**
 * The parts of the logbook that change when a checked backup is restored. Its trips replace the
 * current ones and bring their unit along. What the backup does not have stays: photos, the
 * running trip, cars, and every trip when it holds none.
 */
export const restoreBackup = (log, backup) => {
  const unit = backup.unit ?? log.unit;
  const mine = new Map([...log.trips, log.activeTrip].map((trip) => [trip?.id, trip]));
  return {
    unit,
    trips:
      backup.trips.length > 0
        ? backup.trips.map((trip) => withPhotosFrom(trip, mine.get(trip.id)))
        : log.trips.map((trip) => convertTrip(trip, log.unit, unit)),
    activeTrip: log.activeTrip ? convertTrip(log.activeTrip, log.unit, unit) : backup.activeTrip,
    vehicles: [...new Set([...log.vehicles, ...backup.vehicles])].sort(),
  };
};

const countOf = (trips) => {
  if (trips.length === 0) return "no trips";
  return trips.length === 1 ? "1 trip" : `${trips.length} trips`;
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
    !log.activeTrip && backup.activeTrip && "The backup also has a running trip.",
    !backup.unit &&
      `The file does not say its unit. Its numbers will count as ${nameOf(log.unit)}.`,
    backup.unit &&
      backup.unit !== log.unit &&
      `The backup is in ${nameOf(backup.unit)}. The app switches to ${nameOf(backup.unit)}.`,
    backup.settings &&
      "The settings in the file replace yours, such as Bluetooth, home and work and calibration.",
  ].filter(Boolean);
};
