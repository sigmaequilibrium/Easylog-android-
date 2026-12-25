// The saved trips, the running trip, the cars, the unit and the snapshots. The app reads and
// changes them here and nowhere else. `readings` are the last odometer readings of cars whose trips
// are gone, see readings.js.
//
// - A change starts from what is stored at that moment. Two changes in a row, a late answer from
//   the network and a second window never undo each other.
// - Nothing is written before the first change. Data of earlier versions is tidied up with it.
// - A change is stored completely or not at all. When the storage is full, older snapshots make
//   room, then photos that are not stored yet. Trips are never left out: what does not fit stays
//   in memory, is tried again with the next change, and `saving` says so.
import {
  ACTIVE_TRIP_KEY,
  BACKUPS_KEY,
  OWN_DATA_KEY,
  READINGS_KEY,
  TRIPS_KEY,
  UNIT_KEY,
  VEHICLES_KEY,
} from "../constants/storageKeys.js";
import { newId } from "../utils/id.js";
import { tidyReadings } from "./readings.js";
import { SAMPLE_VEHICLES } from "./sampleTrips.js";
import { photosOf, readTrip, tidyTrips, withKnownPhotos, withoutPhotos } from "./trips.js";

const KEYS = {
  trips: TRIPS_KEY,
  activeTrip: ACTIVE_TRIP_KEY,
  vehicles: VEHICLES_KEY,
  readings: READINGS_KEY,
  snapshots: BACKUPS_KEY,
};

// Where the first versions of the app kept the same things. Taken over and removed with the first
// change, or else a deleted trip would come back from there.
const OLD_KEYS = {
  trips: "snaplog_trips",
  activeTrip: "snaplog_active_trip",
  vehicles: "snaplog_vehicles",
  snapshots: "snaplog_backups",
  unit: "snaplog_unit",
};

const ALL_KEYS = [...Object.values(KEYS), UNIT_KEY, OWN_DATA_KEY, ...Object.values(OLD_KEYS)];

const MAX_SNAPSHOTS = 6;

// Every snapshot is a copy of all trips. Together they get about a quarter of the storage.
const SNAPSHOT_ROOM = 1300000;

// Chromium stores 5.2 million characters for a site. Other browsers may store less.
const USUAL_ROOM = 5200000;

const ALMOST_FULL = 0.8;

const asList = (value) => (Array.isArray(value) ? value : []);

const lengthOf = (text) => text?.length ?? 0;

// Everything here is replaced and never changed in place, so a value is turned into text once.
const texts = new WeakMap();
const textOf = (value) => {
  if (!texts.has(value)) texts.set(value, JSON.stringify(value));
  return texts.get(value);
};

// The old list when the new one holds the same things. Then React sees that nothing changed.
const keepList = (before, after) =>
  Array.isArray(before) &&
  Array.isArray(after) &&
  before.length === after.length &&
  before.every((item, i) => item === after[i])
    ? before
    : after;

const readSnapshot = (snapshot, unit) => {
  if (!Array.isArray(snapshot?.data) || Number.isNaN(Date.parse(snapshot.timestamp))) return [];
  if (snapshot.unit) return [snapshot];
  const data = tidyTrips(snapshot.data);
  return data.length > 0 ? [{ ...snapshot, tripCount: data.length, unit, data }] : [];
};

const addSnapshot = (snapshots, { trips, unit }) => {
  if (trips.length === 0) return snapshots;
  const data = trips.map(withoutPhotos);
  const [newest] = snapshots;
  if (newest && newest.unit === unit && textOf(newest.data) === textOf(data)) return snapshots;
  const snapshot = {
    id: newId(),
    timestamp: new Date().toISOString(),
    tripCount: data.length,
    sizeBytes: new Blob([textOf(data)]).size,
    unit,
    data,
  };
  let room = SNAPSHOT_ROOM;
  return [snapshot, ...snapshots]
    .slice(0, MAX_SNAPSHOTS)
    .filter(({ sizeBytes }, i) => (room -= sizeBytes) >= 0 || i === 0);
};

// What always holds: a trip is either running or finished, and the cars of all trips are in the
// list of cars. The trip may have been finished in another window, or saved too early by an
// earlier version.
const settle = (log) => {
  let { trips, activeTrip } = log;
  const copy = activeTrip && trips.find(({ id }) => id === activeTrip.id);
  if (copy?.end) activeTrip = null;
  else if (copy) trips = trips.filter((trip) => trip !== copy);
  const missing = [...trips, activeTrip]
    .map((trip) => trip?.registrationNumber?.trim().toUpperCase())
    .filter((plate) => plate && !log.vehicles.includes(plate));
  const vehicles =
    missing.length > 0 ? [...new Set([...log.vehicles, ...missing])].sort() : log.vehicles;
  return { ...log, trips, activeTrip, vehicles };
};

const hasOwnData = ({ trips, activeTrip, vehicles }) =>
  trips.length > 0 || !!activeTrip || vehicles.length > 0;

export const openLogbook = (storage) => {
  const listeners = new Set();
  const parsed = new Map();
  let state;
  let seen = [];
  // The changes that did not fit into the storage, to lay them over what another window stores.
  let unsaved = [];
  // How much was stored when new photos had to be left out, or 0.
  let photosLeftOutAt = 0;
  // How much fits. A failed change shows that it is less, a later one of that size that it is more.
  let room = USUAL_ROOM;
  let refusal;

  const read = (key) => {
    const text = storage.getItem(key);
    if (parsed.get(key)?.text !== text) {
      let value;
      try {
        value = JSON.parse(text) ?? undefined;
      } catch (error) {
        console.error(`Failed to parse ${key}`, error);
      }
      parsed.set(key, { text, value });
    }
    return parsed.get(key).value;
  };

  const load = () => {
    const unit =
      (storage.getItem(UNIT_KEY) || storage.getItem(OLD_KEYS.unit)) === "mi" ? "mi" : "km";
    const snapshots = asList(read(KEYS.snapshots) ?? read(OLD_KEYS.snapshots)).flatMap((snapshot) =>
      readSnapshot(snapshot, unit),
    );
    const savedTrips = read(KEYS.trips);
    let trips = tidyTrips([...asList(savedTrips), ...asList(read(OLD_KEYS.trips))]);
    if (!Array.isArray(savedTrips) && trips.length === 0) trips = snapshots[0]?.data ?? [];
    const activeTrip = read(KEYS.activeTrip) ?? read(OLD_KEYS.activeTrip);
    let vehicles = asList(read(KEYS.vehicles) ?? read(OLD_KEYS.vehicles)).filter(
      (plate) => typeof plate === "string" && plate.trim() !== "",
    );
    const ownDataKnown = storage.getItem(OWN_DATA_KEY) !== null;
    if (!ownDataKnown) vehicles = vehicles.filter((plate) => !SAMPLE_VEHICLES.includes(plate));
    const log = settle({
      trips,
      activeTrip: readTrip(activeTrip),
      vehicles,
      readings: tidyReadings(read(KEYS.readings)),
      unit,
      snapshots,
    });
    return { ...log, ownData: ownDataKnown || hasOwnData(log) };
  };

  const usedRoom = () => ALL_KEYS.reduce((sum, key) => sum + lengthOf(storage.getItem(key)), 0);

  const setState = (log) => {
    const next = { ...log };
    for (const part of ["trips", "vehicles", "snapshots"]) {
      next[part] = keepList(state?.[part], log[part]);
    }
    const used = usedRoom();
    // The user has made room since then.
    if (used < photosLeftOutAt * ALMOST_FULL) photosLeftOutAt = 0;
    if (unsaved.length > 0) next.saving = "full";
    else if (photosLeftOutAt > 0) next.saving = "photos";
    else next.saving = used > room * ALMOST_FULL ? "low" : "ok";
    if (state && Object.keys(next).every((part) => next[part] === state[part])) return;
    state = next;
    listeners.forEach((listener) => listener());
  };

  // Takes over what another window stored.
  const refresh = () => {
    const now = ALL_KEYS.map((key) => storage.getItem(key));
    if (state && now.every((text, i) => text === seen[i])) return;
    seen = now;
    setState(unsaved.reduce((log, step) => step(log), load()));
  };

  const put = (key, text) => (text == null ? storage.removeItem(key) : storage.setItem(key, text));

  // Stores everything that is new, or nothing at all.
  const write = (log, settings) => {
    const wanted = {
      ...settings,
      ...Object.fromEntries(Object.values(OLD_KEYS).map((key) => [key, null])),
      ...Object.fromEntries(
        Object.entries(KEYS).map(([part, key]) => [key, log[part] && textOf(log[part])]),
      ),
      [UNIT_KEY]: log.unit,
      [OWN_DATA_KEY]: log.ownData ? "true" : null,
    };
    const changes = Object.entries(wanted)
      .map(([key, after]) => ({ key, before: storage.getItem(key), after }))
      .filter(({ before, after }) => before !== after);
    // What grows goes first: if the phone stops the app half way, a finished trip is there twice
    // and not gone. Only when the room is tight, what gets smaller has to go first.
    const growth = ({ before, after }) => lengthOf(after) - lengthOf(before);
    const used = usedRoom();
    const peak = changes.reduce((sum, change) => sum + Math.max(0, growth(change)), used);
    changes.sort((a, b) => growth(b) - growth(a));
    if (peak > room * ALMOST_FULL) changes.reverse();
    const done = [];
    try {
      for (const change of changes) {
        put(change.key, change.after);
        done.unshift(change);
      }
    } catch (error) {
      refusal = error;
      for (const { key, before } of done) put(key, before);
      room = Math.min(
        room,
        changes.reduce((sum, change) => sum + growth(change), used),
      );
      return false;
    }
    if (usedRoom() >= room) room = USUAL_ROOM;
    for (const [part, key] of Object.entries(KEYS)) {
      parsed.set(key, { text: storage.getItem(key), value: log[part] ?? undefined });
    }
    seen = ALL_KEYS.map((key) => storage.getItem(key));
    return true;
  };

  // The log in smaller and smaller versions, the least painful first.
  function* attempts(log, snapshotsToKeep) {
    yield log;
    let { snapshots } = log;
    while (snapshots.length > snapshotsToKeep) {
      snapshots = snapshots.slice(0, -1);
      yield { ...log, snapshots };
    }
    const stored = load();
    const known = new Map(
      [...stored.trips, stored.activeTrip].filter(Boolean).map((trip) => [trip.id, photosOf(trip)]),
    );
    const withoutNew = (trip) => withKnownPhotos(trip, known.get(trip.id) ?? []);
    yield {
      ...log,
      snapshots,
      trips: log.trips.map(withoutNew),
      activeTrip: log.activeTrip && withoutNew(log.activeTrip),
      withoutNewPhotos: true,
    };
  }

  const save = (log, snapshotsToKeep, settings) => {
    for (const { withoutNewPhotos, ...attempt } of attempts(log, snapshotsToKeep)) {
      if (write(attempt, settings)) {
        unsaved = [];
        if (withoutNewPhotos) photosLeftOutAt = usedRoom();
        setState(attempt);
        return true;
      }
    }
    console.warn(`The logbook could not be stored: ${refusal.message}`);
    return false;
  };

  /**
   * Changes the logbook: edit(log) gets the newest state and gives the parts that change. It must
   * not change anything itself, because it may run again.
   *
   * snapshot  "after": a change of the trips is kept as a snapshot too, this is the default.
   *           "before": the trips as they were are kept, and nothing is changed when that does not
   *           fit. For everything that replaces the whole logbook.
   *           "none": for small corrections that the user did not make.
   * settings  other texts to store with the change, by localStorage key.
   *
   * Tells whether the change is stored.
   */
  const change = (edit, { snapshot = "after", settings } = {}) => {
    refresh();
    const step = (log) => {
      const next = settle({ ...log, ...edit(log) });
      next.trips = keepList(log.trips, next.trips);
      next.vehicles = keepList(log.vehicles, next.vehicles);
      next.ownData ||= hasOwnData(next);
      if (snapshot === "before") next.snapshots = addSnapshot(log.snapshots, log);
      else if (snapshot === "after" && next.trips !== log.trips) {
        next.snapshots = addSnapshot(next.snapshots, next);
      }
      return next;
    };
    const next = step(state);
    const changed = Object.keys(next).some((part) => next[part] !== state[part]);
    if (!changed && !settings) return unsaved.length === 0;
    if (save(next, snapshot === "before" ? 1 : 0, settings)) return true;
    if (snapshot !== "before") {
      unsaved.push(step);
      setState(next);
    }
    return false;
  };

  const subscribe = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };

  refresh();
  return { getState: () => state, subscribe, change, refresh };
};

export const logbook = typeof window === "undefined" ? null : openLogbook(window.localStorage);

if (logbook) {
  window.addEventListener("storage", ({ key }) => {
    if (key === null || ALL_KEYS.includes(key)) logbook.refresh();
  });
  // A window that was asleep may have missed what the others stored.
  window.addEventListener("pageshow", logbook.refresh);
  document.addEventListener("visibilitychange", logbook.refresh);
}
