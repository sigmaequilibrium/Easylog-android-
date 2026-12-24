import { isCoordinates } from "../services/geocoding.js";
import { isWithinDays } from "./dates.js";

// A text cell. A spreadsheet runs a text that starts with = + - or @ as a formula, an apostrophe
// in front prevents that. Coordinates such as "-33.8688°, 151.2093°" are no formula.
const textCell = (text) => {
  const isFormula = /^\s*[=+\-@]/.test(text) && !isCoordinates(text);
  return `"${isFormula ? "'" : ""}${text.replace(/"/g, '""')}"`;
};

const optionalCell = (text) => (text ? textCell(text) : "");

const sumOfDistances = (trips) => trips.reduce((sum, trip) => sum + (trip.distance || 0), 0);

const matchesType = (trip, filterType) => {
  switch (filterType) {
    case "all":
      return true;
    case "unverified":
      return trip.verificationStatus === "pending";
    case "gps":
      return trip.trackingMode === "gps" || trip.triggerSource === "bluetooth";
    default:
      return (trip.tripType || "work") === filterType;
  }
};

/**
 * The logbook as CSV text, or null when no trip matches. The summary covers every trip of the
 * vehicle in the period, the rows below follow the type filter too.
 */
export const buildLogbookCsv = ({
  trips,
  filterType = "all",
  vehicle = "",
  startDate = "",
  endDate = "",
  distanceUnit = "km",
  language,
}) => {
  const inPeriod = trips.filter(
    (trip) =>
      (!vehicle || trip.registrationNumber === vehicle) &&
      isWithinDays(trip.start.timestamp, startDate, endDate),
  );
  if (inPeriod.length === 0) return null;
  const total = sumOfDistances(inPeriod);
  const business = sumOfDistances(inPeriod.filter((trip) => (trip.tripType || "work") === "work"));
  const businessUse = total > 0 ? ((business / total) * 100).toFixed(2) : "0.00";
  const unitName = distanceUnit === "km" ? "Km" : "Mi";
  const showDay = (day) => {
    if (!day) return "All";
    const [year, month, date] = day.split("-").map(Number);
    return new Date(year, month - 1, date).toLocaleDateString(language);
  };
  const dateAndTime = (reading) => {
    const time = new Date(reading.timestamp);
    return [
      textCell(time.toLocaleDateString(language)),
      textCell(time.toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit" })),
      Math.round(reading.value),
    ];
  };
  const recordedBy = (trip) => {
    if (trip.isCalibration) return "ATO Calibration";
    return trip.trackingMode === "gps" ? "GPS" : "Camera";
  };
  const summary = [
    "LOGBOOK SUMMARY",
    `Period: ${showDay(startDate)} to ${showDay(endDate)}`,
    `Vehicle: ${vehicle || "All"}`,
    `Total Trips: ${inPeriod.length}`,
    `Total ${unitName}: ${total.toFixed(1)}`,
    `Business ${unitName}: ${business.toFixed(1)}`,
    `Business Use: ${businessUse}%`,
  ].map(textCell);
  const header = [
    "Start Date",
    "Start Time",
    `Start Odometer (${distanceUnit})`,
    "End Date",
    "End Time",
    `End Odometer (${distanceUnit})`,
    `Distance (${distanceUnit})`,
    "Registration",
    "Type",
    "Tracking Mode",
    "Client Name",
    "Start Location",
    "End Location",
    "Status",
    "Reason/Notes",
  ];
  const rows = inPeriod
    .filter((trip) => matchesType(trip, filterType))
    .map((trip) => [
      ...dateAndTime(trip.start),
      ...(trip.end ? dateAndTime(trip.end) : ["", "", ""]),
      Math.round((trip.distance || 0) * 100) / 100,
      optionalCell(trip.registrationNumber),
      trip.tripType || "work",
      textCell(recordedBy(trip)),
      optionalCell(trip.clientName),
      optionalCell(trip.startLocation?.address),
      optionalCell(trip.endLocation?.address),
      textCell(trip.status || ""),
      textCell(`${trip.isCalibration ? "[CALIBRATION SYNC] " : ""}${trip.notes || ""}`),
    ]);
  // The mark in front tells Excel that the text is UTF-8.
  const lines = [...summary, "", ...[header, ...rows].map((cells) => cells.join(","))];
  return `\uFEFF${lines.join("\n")}`;
};
