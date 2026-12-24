import { newId } from "../utils/id.js";

const CALIBRATION_KEY_PREFIX = "easylog_calibration_";

const CALIBRATION_INTERVAL_DAYS = 30;

export function getCalibrationStatus(e, t, s = CALIBRATION_INTERVAL_DAYS) {
  if (!e) {
    return {
      vehicleReg: "",
      lastCalibrationDate: null,
      lastCalibrationOdometer: null,
      daysSinceLastCalibration: 0,
      isOverdue: false,
      intervalDays: s,
    };
  }
  const o = e.toUpperCase();
  let lastCalibrationDate = null;
  let lastCalibrationOdometer = null;
  if (typeof window !== "undefined") {
    try {
      const y = localStorage.getItem(`${CALIBRATION_KEY_PREFIX}${o}`);
      if (y) {
        const g = JSON.parse(y);
        lastCalibrationDate = g.lastCalibrationDate;
        lastCalibrationOdometer = g.lastCalibrationOdometer;
      }
    } catch (error) {
      console.warn("Error reading calibration cache", error);
    }
  }
  if (!lastCalibrationDate) {
    const y = t.filter(
      (g) => g.registrationNumber?.toUpperCase() === o && g.isCalibration && g.end?.timestamp,
    );
    if (y.length > 0) {
      y.sort((g, M) => new Date(M.end.timestamp).getTime() - new Date(g.end.timestamp).getTime());
      lastCalibrationDate = y[0].end.timestamp;
      lastCalibrationOdometer = y[0].end.value;
    }
  }
  if (!lastCalibrationDate) {
    const y = t.filter((g) => g.registrationNumber?.toUpperCase() === o && g.start?.timestamp);
    if (y.length > 0) {
      y.sort(
        (g, M) => new Date(g.start.timestamp).getTime() - new Date(M.start.timestamp).getTime(),
      );
      lastCalibrationDate = y[0].start.timestamp;
      lastCalibrationOdometer = y[0].start.value;
    }
  }
  if (!lastCalibrationDate) {
    return {
      vehicleReg: o,
      lastCalibrationDate: null,
      lastCalibrationOdometer: null,
      daysSinceLastCalibration: 0,
      isOverdue: false,
      intervalDays: s,
    };
  }
  const u = new Date(lastCalibrationDate).getTime();
  const f = Date.now();
  const m = Math.max(0, f - u);
  const daysSinceLastCalibration = Math.floor(m / (1000 * 60 * 60 * 24));
  const isOverdue = daysSinceLastCalibration >= s;
  return {
    vehicleReg: o,
    lastCalibrationDate,
    lastCalibrationOdometer,
    daysSinceLastCalibration,
    isOverdue,
    intervalDays: s,
  };
}

export function getOverdueCalibrations(e, t, s = CALIBRATION_INTERVAL_DAYS) {
  return e.map((o) => getCalibrationStatus(o, t, s)).filter((o) => o.isOverdue);
}

function saveCalibrationRecord(
  e,
  lastCalibrationOdometer,
  lastCalibrationDate = new Date().toISOString(),
) {
  if (!(typeof window === "undefined" || !e)) {
    try {
      const o = {
        lastCalibrationDate,
        lastCalibrationOdometer,
        intervalDays: CALIBRATION_INTERVAL_DAYS,
      };
      localStorage.setItem(`${CALIBRATION_KEY_PREFIX}${e.toUpperCase()}`, JSON.stringify(o));
    } catch (error) {
      console.warn("Error saving calibration record", error);
    }
  }
}

/** Moves the calibration of a car to its new plate. When both have one, the newer one stays. */
export function renameCalibration(from, to) {
  const [oldKey, newKey] = [from, to].map((e) => `${CALIBRATION_KEY_PREFIX}${e.toUpperCase()}`);
  const text = localStorage.getItem(oldKey);
  if (!text || oldKey === newKey) {
    return;
  }
  const dateOf = (record) => JSON.parse(record)?.lastCalibrationDate ?? "";
  try {
    const known = localStorage.getItem(newKey);
    if (!known || dateOf(text) > dateOf(known)) {
      localStorage.setItem(newKey, text);
    }
    localStorage.removeItem(oldKey);
  } catch (error) {
    console.warn("Error moving calibration record", error);
  }
}

// Whether this is the first time that the logbook learns the odometer of a car. There is no trip
// yet, or the trips were only counted up from 0 and are far below the dashboard. What the car drove
// before is no trip then. A new car that is logged from 0 on is not far below its dashboard.
export function isFirstReading(vehicle, reading, trips) {
  const ofCar = trips.filter(
    (trip) => trip.end && trip.registrationNumber?.toUpperCase() === vehicle.toUpperCase(),
  );
  if (ofCar.length === 0) {
    return true;
  }
  const first = ofCar.reduce((a, b) =>
    new Date(b.start.timestamp) < new Date(a.start.timestamp) ? b : a,
  );
  const highest = Math.max(...ofCar.map((trip) => trip.end.value));
  return (
    !ofCar.some((trip) => trip.isCalibration) &&
    Math.round(first.start.value) === 0 &&
    highest < reading / 2
  );
}

// A first reading is a starting point: it starts and ends at the reading of the dashboard.
export function buildCalibrationTrip(e, t, logbookReading, o, a, distanceUnit, isFirst) {
  const s = isFirst ? t : logbookReading;
  const calibrationDrift = t - s;
  const timestamp = new Date().toISOString();
  const f = calibrationDrift > 0 ? calibrationDrift : 0;
  const m = "personal";
  let x = a?.trim() || "ATO Monthly Odometer Calibration & Cluster Alignment";
  if (isFirst) {
    x += ` (First reading of this car: the logbook starts at ${t} ${distanceUnit})`;
  } else if (calibrationDrift !== 0) {
    const y = calibrationDrift > 0 ? `+${calibrationDrift}` : `${calibrationDrift}`;
    x += ` (Dashboard cluster adjusted ${y} ${distanceUnit} vs GPS estimate. Logbook baseline synchronized)`;
  } else {
    x += " (Dashboard verified: 100% exact match with GPS estimate)";
  }
  const b = {
    id: newId(),
    status: "completed",
    verificationStatus: "verified",
    start: {
      value: s,
      timestamp,
      imageUrl: o,
    },
    end: {
      value: t,
      timestamp,
      imageUrl: o,
    },
    distance: f,
    tripType: m,
    clientName: "ATO Odometer Calibration",
    registrationNumber: e.toUpperCase(),
    notes: x,
    trackingMode: "camera",
    triggerSource: "manual",
    isCalibration: true,
    calibrationDrift,
    calibrationReason: x,
  };
  saveCalibrationRecord(e, t, timestamp);
  return b;
}
