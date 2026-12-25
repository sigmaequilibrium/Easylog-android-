const MILES_PER_KM = 0.621371;

// Two decimals are kept, so that converting there and back gives the same numbers again.
const convert = (value, from, to) => {
  if (value == null || from === to) return value;
  const converted = to === "mi" ? value * MILES_PER_KM : value / MILES_PER_KM;
  return Math.round(converted * 100) / 100;
};

/** Odometer readings by plate in the other unit, "km" or "mi". */
export const convertReadings = (readings, from, to) =>
  Object.fromEntries(
    Object.entries(readings).map(([plate, reading]) => [
      plate,
      { ...reading, value: convert(reading.value, from, to) },
    ]),
  );

// The trip with its distance and odometer readings in the other unit, "km" or "mi".
export const convertTrip = (trip, from, to) => {
  if (!trip || from === to) return trip;
  const converted = {
    ...trip,
    start: { ...trip.start, value: convert(trip.start.value, from, to) },
    end: trip.end && { ...trip.end, value: convert(trip.end.value, from, to) },
    distance: convert(trip.distance, from, to),
  };
  if (trip.calibrationDrift != null) {
    converted.calibrationDrift = convert(trip.calibrationDrift, from, to);
  }
  // A running trip that has stopped, see services/liveTrip.js.
  if (trip.stop) {
    converted.stop = { ...trip.stop, distance: convert(trip.stop.distance, from, to) };
  }
  return converted;
};
