// Made-up trips that show what a logbook looks like. They are on screen until the user has a car or
// a trip of their own, marked as samples. They are never saved, counted or exported.
export const SAMPLE_TRIPS = [
  {
    id: "demo-1",
    status: "completed",
    verificationStatus: "verified",
    start: {
      value: 45200,
      timestamp: new Date(Date.now() - 172800000).toISOString(),
      location: {
        latitude: -33.8688,
        longitude: 151.2093,
        address: "George St, Sydney CBD",
      },
    },
    end: {
      value: 45245,
      timestamp: new Date(Date.now() - 172800000 + 5400000).toISOString(),
      location: {
        latitude: -33.8915,
        longitude: 151.2767,
        address: "Campbell Parade, Bondi Beach",
      },
    },
    distance: 45,
    notes: "Grocery run & errand",
    clientName: "Personal",
    tripType: "personal",
    registrationNumber: "ABC-123",
    trackingMode: "gps",
    startLocation: {
      latitude: -33.8688,
      longitude: 151.2093,
      address: "George St, Sydney CBD",
    },
    endLocation: {
      latitude: -33.8915,
      longitude: 151.2767,
      address: "Campbell Parade, Bondi Beach",
    },
    routeCoordinates: [
      [-33.8688, 151.2093],
      [-33.876, 151.228],
      [-33.884, 151.252],
      [-33.8915, 151.2767],
    ],
  },
  {
    id: "demo-2",
    status: "completed",
    verificationStatus: "pending",
    start: {
      value: 45310,
      timestamp: new Date(Date.now() - 86400000).toISOString(),
      location: {
        latitude: -33.8688,
        longitude: 151.2093,
        address: "Sydney Tech Park",
      },
    },
    end: {
      value: 45432,
      timestamp: new Date(Date.now() - 86400000 + 7200000).toISOString(),
      location: {
        latitude: -33.815,
        longitude: 151.0011,
        address: "Parramatta Business Centre",
      },
    },
    distance: 122,
    notes: "Site visit for project review",
    clientName: "Acme Corp",
    tripType: "work",
    registrationNumber: "XYZ-999",
    trackingMode: "gps",
    triggerSource: "bluetooth",
    startLocation: {
      latitude: -33.8688,
      longitude: 151.2093,
      address: "Sydney Tech Park",
    },
    endLocation: {
      latitude: -33.815,
      longitude: 151.0011,
      address: "Parramatta Business Centre",
    },
    routeCoordinates: [
      [-33.8688, 151.2093],
      [-33.852, 151.13],
      [-33.834, 151.065],
      [-33.815, 151.0011],
    ],
  },
];

export const SAMPLE_VEHICLES = SAMPLE_TRIPS.map((trip) => trip.registrationNumber);

const sampleOf = (trip) => SAMPLE_TRIPS.find((sample) => sample.id === trip.id);

export const isSampleTrip = (trip) => !!sampleOf(trip);

// The user's own trip, typed over a sample. The places, the route and the way it was recorded
// belong to the sample and stay behind.
export const ownTripFromSample = (trip, id) => {
  const { startLocation, endLocation, routeCoordinates, trackingMode, triggerSource, ...typed } =
    trip;
  return {
    ...typed,
    id,
    start: { ...trip.start, location: undefined },
    end: trip.end && { ...trip.end, location: undefined },
  };
};

// Earlier versions saved the samples together with the user's trips. They are left out here, unless
// the user has typed a trip of their own over one.
export const withoutSamples = (trips) =>
  trips.flatMap((trip) => {
    const sample = sampleOf(trip);
    if (!sample) return [trip];
    const untouched =
      trip.start.value === sample.start.value &&
      trip.end?.value === sample.end.value &&
      ["notes", "clientName", "registrationNumber"].every(
        (field) => (trip[field] || "") === sample[field],
      );
    return untouched ? [] : [ownTripFromSample(trip, `edited-${trip.id}`)];
  });
