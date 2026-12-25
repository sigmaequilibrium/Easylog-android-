// The last odometer reading of each car. It is the end of its last trip. When the trips of a car
// are archived or replaced by a backup, the logbook keeps its last reading in `readings`:
//
// value      the odometer
// timestamp  when it was read
// isCounted  whether it was only counted up from 0, because nobody has entered the odometer yet
import { isObject, isReading } from "./trips.js";

const timeOf = ({ timestamp }) => new Date(timestamp).getTime();

/** What is stored or in a file as kept readings, without anything that is not one. */
export const tidyReadings = (readings) =>
  Object.fromEntries(
    Object.entries(isObject(readings) ? readings : {}).filter(([, reading]) => isReading(reading)),
  );

/** The last reading of a car, or null. Its trips count more than what was kept. */
export const lastReadingOf = ({ trips, readings }, vehicle) => {
  const plate = vehicle?.toUpperCase();
  const ofCar = trips.filter(
    ({ registrationNumber, status, end }) =>
      registrationNumber?.toUpperCase() === plate && status === "completed" && end,
  );
  const kept = readings[plate];
  if (ofCar.length === 0) return kept ?? null;
  const [first] = ofCar.map(({ start }) => start).sort((a, b) => timeOf(a) - timeOf(b));
  const [{ value, timestamp }] = ofCar.map(({ end }) => end).sort((a, b) => timeOf(b) - timeOf(a));
  const isCounted =
    (Math.round(first.value) === 0 || !!kept?.isCounted) &&
    !ofCar.some(({ isCalibration }) => isCalibration);
  return { value, timestamp, isCounted };
};

/** The last readings of all cars by plate, to keep them when the trips go. */
export const lastReadings = (log) => {
  const plates = log.trips.map(({ registrationNumber }) => registrationNumber?.toUpperCase());
  const ofTrips = [...new Set(plates)]
    .map((plate) => [plate, plate && lastReadingOf(log, plate)])
    .filter(([, reading]) => reading);
  return { ...log.readings, ...Object.fromEntries(ofTrips) };
};

/** The kept reading of a car goes to its new plate. When both have one, the newer one stays. */
export const renameReading = (readings, from, to) => {
  const { [from]: moved, ...others } = readings;
  if (!moved || (others[to] && timeOf(others[to]) > timeOf(moved))) return others;
  return { ...others, [to]: moved };
};
