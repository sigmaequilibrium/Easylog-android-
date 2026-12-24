// The day every test takes place on, in the middle of a financial year.
export const now = new Date("2026-02-10T10:00:00+11:00");

// A finished trip as the app stores it. The changes are laid over it.
export const trip = ({
  id = "trip-1",
  hoursAgo = 2,
  from = 10000,
  distance = 20,
  startLocation = { latitude: -33.8688, longitude: 151.2093, address: "1 George St, Sydney" },
  endLocation = { latitude: -33.815, longitude: 151.0011, address: "2 Church St, Parramatta" },
  ...changes
} = {}) => {
  const started = now.getTime() - hoursAgo * 3600000;
  return {
    id,
    status: "completed",
    verificationStatus: "verified",
    start: { value: from, timestamp: new Date(started).toISOString(), location: startLocation },
    end: {
      value: from + Math.round(distance),
      timestamp: new Date(started + 1800000).toISOString(),
      location: endLocation,
    },
    distance,
    notes: "",
    clientName: "",
    tripType: "work",
    registrationNumber: "CAR-1",
    trackingMode: "gps",
    startLocation,
    endLocation,
    ...changes,
  };
};

// A trip that has not ended yet.
export const runningTrip = (changes) => ({
  ...trip({ id: "running", ...changes }),
  status: "active",
  verificationStatus: undefined,
  end: undefined,
  endLocation: undefined,
});
