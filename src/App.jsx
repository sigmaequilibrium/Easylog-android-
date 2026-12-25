import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  ArrowRight,
  Bluetooth,
  BookOpen,
  Briefcase,
  Camera,
  CarFront,
  CircleAlert,
  CircleCheck,
  CornerDownRight,
  FileCheck,
  Gauge,
  HardDrive,
  Info,
  Navigation,
  Play,
  Settings,
  Square,
  User,
  UserX,
  X,
  Zap,
} from "lucide-react";
import { BluetoothSetupModal } from "./components/BluetoothSetupModal";
import { CalibrationDueBanner } from "./components/CalibrationDueBanner";
import { CalibrationModal } from "./components/CalibrationModal";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { InstallAppButton } from "./components/InstallAppButton";
import { LiveTrackingHud } from "./components/LiveTrackingHud";
import { MissedTripModal } from "./components/MissedTripModal";
import { OdometerScanner } from "./components/OdometerScanner";
import { OfflineBanner } from "./components/OfflineBanner";
import { RouteMapModal } from "./components/RouteMapModal";
import { SettingsModal } from "./components/SettingsModal";
import { StartTripModal } from "./components/StartTripModal";
import { StorageBanner } from "./components/StorageBanner";
import { TripEditor } from "./components/TripEditor";
import { TripList } from "./components/TripList";
import { TripSummaryModal } from "./components/TripSummaryModal";
import { VerificationQueue } from "./components/VerificationQueue";
import { HIGH_ACCURACY_KEY, TRACKING_MODE_KEY, WAKE_LOCK_KEY } from "./constants/storageKeys";
import {
  isUnresolved,
  lookUpPlaces,
  repairAddresses,
  unresolvedPlaces,
  withAddress,
} from "./services/addressRepair";
import {
  createBackup,
  describeRestore,
  readBackup,
  readSettings,
  restoreBackup,
} from "./services/backupFile";
import {
  connectBackupFolder,
  disconnectBackupFolder,
  getBackupFolderName,
  hasBackupFolder,
  listFolderBackups,
  readFolderBackup,
  writeBackupToFolder,
} from "./services/backupFolder";
import {
  PASSENGER_MODE_KEY,
  loadBluetoothConfig,
  matchVehicleForDevice,
  renameVehicleInConfig,
  saveBluetoothConfig,
  syncAndroidBridgePreferences,
} from "./services/bluetooth";
import {
  getCalibrationStatus,
  getOverdueCalibrations,
  isFirstReading,
  renameCalibration,
} from "./services/calibration";
import { keepScreenOn, playStartTone, playStopTone, vibrate } from "./services/deviceFeedback";
import { addFix, isExactPlace } from "./services/distance";
import { reverseGeocode } from "./services/geocoding";
import { classifyHomeWorkTrip } from "./services/homeWork";
import { getCurrentPosition } from "./services/location";
import {
  completedTrip,
  FRESH,
  isFalseStart,
  isNextDrive,
  placeOf,
  resumeTrip,
  stopTrip,
  takeOverCarTrip,
  withHomeType,
  withLatePlace,
  withoutLiveFields,
} from "./services/liveTrip";
import { logbook } from "./services/logbook";
import {
  notifyCalibrationDue,
  notifyTripEnded,
  notifyTripStarted,
  notifyVerificationNeeded,
  openFromAlert,
} from "./services/notifications";
import { lastReadingOf, lastReadings, renameReading } from "./services/readings";
import { SAMPLE_TRIPS, isSampleTrip, ownTripFromSample } from "./services/sampleTrips";
import { withoutPhotos } from "./services/trips";
import { buildLogbookCsv } from "./utils/csv";
import { financialYearStart, localDay } from "./utils/dates";
import { downloadFile } from "./utils/download";
import { formatDistance, formatOdometer } from "./utils/format";
import { newId } from "./utils/id";
import { convertReadings, convertTrip } from "./utils/units";

// The first versions of the app kept the same settings under another name.
const readSetting = (key) =>
  localStorage.getItem(key) ?? localStorage.getItem(key.replace("easylog_", "snaplog_"));

// A full storage must not stop the app. The setting then holds until the app is closed.
const saveSetting = (key, value) => {
  try {
    localStorage.setItem(key, value);
  } catch (error) {
    console.warn(`Could not save ${key}`, error);
  }
};

const readTrackingMode = () => (readSetting(TRACKING_MODE_KEY) === "camera" ? "camera" : "gps");

// These are on until the user turns them off.
const isSwitchedOn = (key) => (readSetting(key) ?? "true") === "true";

// The day where the user is. It moves on when the app stays open over midnight.
const useToday = () => {
  const [, setDay] = useState();
  useEffect(() => {
    const check = () => setDay(localDay());
    const timer = setInterval(check, 60000);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);
  return localDay();
};

// The trips with this one: in its old place, or as the newest.
const withTrip = (trips, trip) =>
  trips.some(({ id }) => id === trip.id)
    ? trips.map((known) => (known.id === trip.id ? trip : known))
    : [trip, ...trips];

export function App() {
  const {
    activeTrip: e,
    trips: s,
    vehicles: a,
    readings,
    unit: b,
    snapshots: zt,
    ownData,
    saving,
  } = useSyncExternalStore(logbook.subscribe, logbook.getState);
  const setE = (value) =>
    logbook.change(({ activeTrip }) => ({
      activeTrip: typeof value === "function" ? value(activeTrip) : value,
    }));
  const [u, setU] = useState(false);
  const [m, setM] = useState("start");
  const [g, setG] = useState(readTrackingMode);
  const [z, setZ] = useState(() => isSwitchedOn(WAKE_LOCK_KEY));
  const [G, setG_1] = useState(() => isSwitchedOn(HIGH_ACCURACY_KEY));
  const [_, set_] = useState(false);
  const R = e?.distance || 0;
  const [currentSpeed, setCurrentSpeed] = useState(0);
  const [durationSeconds, setDurationSeconds] = useState(0);
  const [S, setS_1] = useState(null);
  const [gpsAccuracy, setGpsAccuracy] = useState(null);
  const [isStationary, setIsStationary] = useState(false);
  const [isWakeLockActive, setIsWakeLockActive] = useState(false);
  const [C, setC] = useState(false);
  const [te, setTe] = useState(loadBluetoothConfig);
  const [se, setSe] = useState(() => localStorage.getItem(PASSENGER_MODE_KEY) === "true");
  // The newest exact position of the phone during the running trip, with its time.
  const newestFix = useRef(null);
  // When the running trip last got farther.
  const movedAt = useRef(0);
  // The id of a trip that the car has ended and that needs no review. It gets saved as soon as the
  // phone knows where it is.
  const [endingId, setEndingId] = useState(null);
  // The stopped trip with what the driver has typed into the open summary so far.
  const reviewedTrip = useRef(null);
  // The newest version of the functions that links, the car and a beacon call. They may do so long
  // after the render that has set them up.
  const automation = useRef({});
  const aeRef = useRef(false);
  const [be, setBe] = useState(false);
  const [je, setJe] = useState(null);
  const today = useToday();
  const [ze, setZe] = useState("all");
  const [dt, setDt] = useState("");
  // Null until the user picks a day. Until then the list goes from the start of the financial
  // year to today.
  const [pickedStart, setPickedStart] = useState(null);
  const [pickedEnd, setPickedEnd] = useState(null);
  const Je = pickedStart ?? financialYearStart(today);
  const mt = pickedEnd ?? today;
  const [Ge, setGe] = useState(false);
  const unverifiedTrips = useMemo(() => s.filter((D) => D.verificationStatus === "pending"), [s]);
  const overdueVehicles = useMemo(() => getOverdueCalibrations(a, s, 30), [a, s]);
  // Every change of the trips goes through here. It starts from the newest logbook, and the
  // connected folder gets a copy. Tells whether the change is stored.
  const changeTrips = (edit, options) => {
    const before = logbook.getState().trips;
    const isStored = logbook.change(edit, options);
    if (logbook.getState().trips !== before) {
      writeFolderCopy();
    }
    return isStored;
  };
  // Saves the edits made in the queue, by the id of the trip.
  const onEditTrips = (editsById) =>
    changeTrips((log) => ({
      trips: log.trips.map((trip) =>
        editsById[trip.id] ? { ...trip, ...editsById[trip.id] } : trip,
      ),
    }));
  const [ye, setYe] = useState(false);
  const [initialTrip, setInitialTrip] = useState(null);
  const [Xe, setXe] = useState(false);
  const [initialTab, setInitialTab] = useState("setup");
  const [externalBackups, setExternalBackups] = useState([]);
  const [pt, setPt] = useState(false);
  const [connectedFolderName, setConnectedFolderName] = useState(null);
  const [un, setUn] = useState(null);
  const [rr, setRr] = useState(false);
  const sr = (D = "setup") => {
    setInitialTab(D);
    setXe(true);
  };
  const [Hi, setHi] = useState(false);
  const [hn, setHn] = useState(null);
  const [En, setEn] = useState(null);
  const [Ws, setWs] = useState(false);
  const [ve, setVe] = useState(null);
  const [prefilledValue, setPrefilledValue] = useState(null);
  // What the ConfirmDialog asks, or null.
  const [question, setQuestion] = useState(null);
  const [Ot, setOt] = useState(false);
  const [selectedVehicle, setSelectedVehicle] = useState("");
  const [Ql, setQl] = useState(false);
  const Gs = (D) => {
    setSelectedVehicle(D || a[0] || "");
    setOt(true);
  };
  const [js, setJs] = useState(null);
  const showNotification = (message, type = "success") => {
    setJs({
      message,
      type,
    });
    setTimeout(() => setJs(null), 4000);
  };
  // Shows the connected folder and what is in it.
  const loadBackupFolder = async () => {
    const isConnected = await hasBackupFolder();
    setPt(isConnected);
    if (isConnected) {
      setConnectedFolderName(await getBackupFolderName());
      setExternalBackups(await listFolderBackups());
      setRr(false);
    }
  };
  useEffect(() => {
    loadBackupFolder();
    window.addEventListener("beforeinstallprompt", (Pe) => {
      Pe.preventDefault();
      setUn(Pe);
    });
  }, []);
  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    if (!aeRef.current) {
      const J = new URLSearchParams(window.location.search);
      const X = J.get("action");
      const ge = J.get("vehicle");
      if (X === "start_trip" || X === "bluetooth_start") {
        aeRef.current = true;
        window.history.replaceState({}, document.title, window.location.pathname);
        setTimeout(() => {
          automation.current.start(ge, J.get("device"), J.get("mac"));
        }, 500);
      } else if (X === "end_trip" || X === "bluetooth_end") {
        aeRef.current = true;
        window.history.replaceState({}, document.title, window.location.pathname);
        setTimeout(() => {
          automation.current.end();
        }, 500);
      } else if (X === "verify_trips") {
        aeRef.current = true;
        window.history.replaceState({}, document.title, window.location.pathname);
        setTimeout(() => {
          setGe(true);
        }, 500);
      } else if (X === "calibrate") {
        aeRef.current = true;
        window.history.replaceState({}, document.title, window.location.pathname);
        setTimeout(() => {
          automation.current.calibrate(ge);
        }, 500);
      }
    }
    const D = () => {
      setGe(true);
    };
    const Y = (J) => {
      automation.current.calibrate(J?.detail?.vehicleReg);
    };
    window.addEventListener("open-verification-queue", D);
    window.addEventListener("open-calibration-dialog", Y);
    const Q = (J) => {
      const X = J?.detail?.vehicle;
      const ge = J?.detail?.device;
      const Se = J?.detail?.macAddress;
      automation.current.start(X, ge, Se);
    };
    const $ = () => {
      automation.current.end();
    };
    window.addEventListener("android_bluetooth_connected", Q);
    window.addEventListener("android_bluetooth_disconnected", $);
    window.EasyLogNative = {
      isNative: true,
      onBluetoothConnected: (J, X, ge) => {
        automation.current.start(X, J, ge);
      },
      onBluetoothDisconnected: $,
      setPassengerMode: (J) => {
        automation.current.setPassengerMode(J);
      },
      isTripActive: () => !!logbook.getState().activeTrip,
    };
    // The service worker tells which alert the driver has tapped.
    const onMessage = ({ data }) => {
      if (data?.type === "alert-tapped") {
        openFromAlert(data.data);
      }
    };
    navigator.serviceWorker?.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("open-verification-queue", D);
      window.removeEventListener("open-calibration-dialog", Y);
      window.removeEventListener("android_bluetooth_connected", Q);
      window.removeEventListener("android_bluetooth_disconnected", $);
      navigator.serviceWorker?.removeEventListener("message", onMessage);
    };
  }, []);
  useEffect(() => {
    syncAndroidBridgePreferences(te, se);
  }, [se, te]);
  useEffect(() => {
    saveSetting(TRACKING_MODE_KEY, g);
  }, [g]);
  useEffect(() => {
    saveSetting(WAKE_LOCK_KEY, z.toString());
  }, [z]);
  useEffect(() => {
    saveSetting(HIGH_ACCURACY_KEY, G.toString());
  }, [G]);
  useEffect(() => repairAddresses(logbook), []);
  // Asks for the start address of the running trip. The answer may come when it has ended.
  const findStartAddress = async (id, place) => {
    const address = await reverseGeocode(place.latitude, place.longitude);
    if (!isUnresolved(address)) {
      setE((trip) =>
        trip?.id === id ? withHomeType(withAddress([trip], place, address)[0]) : trip,
      );
    }
  };
  // Takes in a position of the phone. It shows where the car is, and gives the running trip its
  // distance and, if that is missing, its start point.
  const takePosition = (id, { coords, timestamp }) => {
    const { activeTrip: before, unit } = logbook.getState();
    if (before?.id !== id) {
      return;
    }
    const { latitude, longitude, accuracy, speed } = coords;
    setGpsAccuracy(accuracy);
    const kmh = speed > 0 ? speed * 3.6 : 0;
    setCurrentSpeed(unit === "mi" ? kmh * 0.621371 : kmh);
    // A phone that wakes up can report an old position first
    const fix = { latitude, longitude, accuracy, speed, time: timestamp || Date.now() };
    if (!isExactPlace(fix)) {
      return;
    }
    newestFix.current = fix;
    setS_1((known) => ({
      ...placeOf(fix),
      address: known?.address || "Tracking GPS route...",
    }));
    logbook.change((log) => {
      if (log.activeTrip?.id !== id) {
        return {};
      }
      const trip = withLatePlace(addFix(log.activeTrip, fix, log.unit), fix, log.unit);
      const hasNewStart = trip.startLocation !== log.activeTrip.startLocation;
      return { activeTrip: hasNewStart ? withHomeType(trip) : trip };
    });
    const { activeTrip: trip } = logbook.getState();
    if (trip?.id !== id) {
      return;
    }
    const { distance, startLocation } = trip;
    if (distance !== before.distance) {
      movedAt.current = Date.now();
      setIsStationary(false);
    } else if (Date.now() - movedAt.current > 180000) {
      setIsStationary(true);
    }
    if (startLocation?.latitude && isUnresolved(startLocation.address)) {
      findStartAddress(id, startLocation);
    }
  };
  // The newest position may be old: the app may have been asleep or was only just opened.
  const hasFreshPosition = () =>
    !!newestFix.current && Date.now() - newestFix.current.time <= FRESH;
  const refreshPosition = async (id) => {
    if (hasFreshPosition()) {
      return;
    }
    try {
      takePosition(id, await getCurrentPosition(true, { useInternetAddress: false }));
    } catch (error) {
      console.warn("Could not get a position for the end of the trip", error);
    }
  };
  useEffect(() => {
    if (!e || e.trackingMode !== "gps") {
      return;
    }
    const { id } = e;
    const D = new Date(e.start.timestamp).getTime();
    // The dialog has just looked up where the car is. After a start by the car or a reload nobody has.
    const isAddressKnown =
      isExactPlace(e.startLocation) &&
      !isUnresolved(e.startLocation.address) &&
      Date.now() - D < 10000;
    const Y = setInterval(() => {
      const Ee = Math.max(0, Math.floor((Date.now() - D) / 1000));
      setDurationSeconds(Ee);
    }, 1000);
    newestFix.current = null;
    movedAt.current = Date.now();
    setIsStationary(false);
    const showAddress = async () => {
      if (newestFix.current) {
        const { latitude, longitude } = newestFix.current;
        const address = await reverseGeocode(latitude, longitude);
        setS_1((known) => known && { ...known, address });
      }
    };
    let X = null;
    if (typeof navigator !== "undefined" && "geolocation" in navigator) {
      X = navigator.geolocation.watchPosition(
        (Ee) => {
          const isFirst = !newestFix.current;
          takePosition(id, Ee);
          if (isFirst && !isAddressKnown) {
            showAddress();
          }
        },
        (Ee) => {
          console.warn("GPS location tracking error:", Ee);
        },
        {
          enableHighAccuracy: G,
          timeout: 20000,
          maximumAge: 3000,
        },
      );
    }
    const ge = setInterval(showAddress, 35000);
    return () => {
      clearInterval(Y);
      clearInterval(ge);
      if (X !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(X);
      }
    };
  }, [e?.id, e?.trackingMode, G]);
  const isGpsTrip = e?.trackingMode === "gps";
  useEffect(() => {
    if (isGpsTrip && z) {
      return keepScreenOn(setIsWakeLockActive);
    }
  }, [isGpsTrip, z]);
  const lastKnownOdoForVehicle = (D) =>
    Math.round(lastReadingOf(logbook.getState(), D)?.value ?? 0) || null;
  const ta = () => {
    if (g === "gps") {
      set_(true);
    } else {
      setM("start");
      setPrefilledValue(null);
      setU(true);
    }
  };
  // A running trip is never replaced. It may have started in another window or by Bluetooth.
  const startTrip = (trip) => {
    setE((activeTrip) => activeTrip || trip);
    if (logbook.getState().activeTrip?.id === trip.id) {
      return true;
    }
    showNotification("A trip is already currently active.", "error");
    return false;
  };
  const newGpsTrip = (startOdo, startLocation, details) => ({
    id: newId(),
    start: { value: startOdo, timestamp: new Date().toISOString(), location: startLocation },
    distance: 0,
    status: "active",
    trackingMode: "gps",
    startLocation,
    ...details,
  });
  // Without a start point yet, the first exact position is the start.
  const startGpsTrip = (trip) => {
    if (!startTrip(trip)) {
      return false;
    }
    setDurationSeconds(0);
    setCurrentSpeed(0);
    setS_1(trip.startLocation.latitude ? trip.startLocation : null);
    setWs(false);
    playStartTone();
    vibrate("start");
    notifyTripStarted(trip);
    return true;
  };
  // What the car has driven since its last trip without the logbook, or null.
  const findGap = (vehicle, currentOdo, time = new Date().toISOString()) => {
    const log = logbook.getState();
    const last = lastReadingOf(log, vehicle);
    // The reading as the user sees it: a converted one has decimals.
    const lastOdo = Math.round(last?.value ?? 0);
    if (currentOdo <= lastOdo || isFirstReading(vehicle, currentOdo, log)) {
      return null;
    }
    return {
      gap: currentOdo - lastOdo,
      lastOdo,
      currentOdo,
      vehicle,
      lastTime: last.timestamp,
      time,
    };
  };
  const onStartGpsTrip = ({ startOdo, vehicle, startLocation, ...entries }) => {
    set_(false);
    const trip = newGpsTrip(startOdo, startLocation, { ...entries, registrationNumber: vehicle });
    const running = logbook.getState().activeTrip;
    if (running?.triggerSource === "bluetooth" && !running.stop) {
      // The car has connected while the form was open.
      setE((activeTrip) => activeTrip && takeOverCarTrip(activeTrip, trip));
    } else if (!startGpsTrip(trip)) {
      return;
    }
    showNotification("GPS tracking active! Drive safely.", "success");
    // The trip is recorded from the first metre. The question about a gap can wait until then.
    const gap = findGap(vehicle, startOdo, trip.start.timestamp);
    if (gap) {
      setEn(gap);
      setHi(true);
    }
  };
  // The summary opens at once. It looks up the addresses itself. When the car has just ended the
  // trip too, the driver counts.
  const onEndTrip = () => {
    playStopTone();
    vibrate("stop");
    setEndingId(null);
    const fix = newestFix.current;
    const time = Date.now();
    setE((trip) => trip && stopTrip(resumeTrip(trip), fix, b, { time }));
    refreshPosition(e.id);
  };
  // Finds the missing addresses of a trip that has just been saved, then sends its alerts.
  const announceTrip = async (id) => {
    const find = () => logbook.getState().trips.find((trip) => trip.id === id);
    const lookUp = lookUpPlaces(unresolvedPlaces([find()]), logbook.change);
    await Promise.race([lookUp, new Promise((resolve) => setTimeout(resolve, 5000))]);
    const trip = find();
    if (!trip) {
      return;
    }
    const { trips, unit } = logbook.getState();
    if (trip.trackingMode === "gps") {
      await notifyTripEnded(trip, unit);
    }
    const waiting = trips.filter(({ verificationStatus }) => verificationStatus === "pending");
    if (waiting.includes(trip)) {
      await notifyVerificationNeeded(trip, unit, waiting.length);
    }
  };
  // Moves the running trip into the logbook. Does nothing when it has already ended.
  const finishTrip = (finished) => {
    logbook.refresh();
    if (logbook.getState().activeTrip?.id !== finished.id) {
      return false;
    }
    const trip = withoutLiveFields(finished);
    const isStored = changeTrips((log) => ({
      trips: withTrip(log.trips, trip),
      activeTrip: null,
    }));
    setVe(trip);
    setWs(true);
    showNotification(
      isStored
        ? `Trip saved (${formatDistance(trip.distance)} ${b}) — added to verification queue`
        : "The storage is full. The trip is not saved yet.",
      isStored ? "success" : "error",
    );
    if (isStored) {
      announceTrip(trip.id);
    }
    return isStored;
  };
  const onSave = (D) => finishTrip({ ...D, verificationStatus: D.verificationStatus || "pending" });
  const onPassengerModeToggle = (D) => {
    setSe(D);
    saveSetting(PASSENGER_MODE_KEY, String(D));
    showNotification(
      D
        ? "Passenger Mode Active: Auto-tracking paused while riding as a passenger."
        : "Passenger Mode Disabled: Normal vehicle tracking active.",
      "success",
    );
  };
  // Starts a trip because the car has connected or a link was opened. It starts at once, so that the
  // car can also end it at once, and its start point is the first exact position.
  const Un = (D, Y, Q) => {
    if (se) {
      showNotification(
        "Passenger Mode is active. Auto-tracking skipped to prevent logging passenger travel.",
        "error",
      );
      return;
    }
    const { matchedMapping } = matchVehicleForDevice(Y, te, Q, D);
    if ((Y || Q) && !matchedMapping) {
      showNotification(`"${Y || Q}" belongs to no car, so no trip was started.`, "error");
      return;
    }
    // The car of the device counts. The plate in a link may be the one that it had before.
    const car = (matchedMapping?.vehicleReg || D)?.toUpperCase();
    const running = logbook.getState().activeTrip;
    if (running?.stop && isNextDrive(running, car, Date.now())) {
      // The drive before is over, but its trip has not been saved yet.
      if (!dropFalseStart(running)) {
        saveDrive(running);
      }
    } else if (running) {
      if (running.stop?.byCar) {
        setE((trip) => trip && resumeTrip(trip));
      }
      showNotification("A trip is already currently active.", "success");
      return;
    }
    const plate = car || (te.vehicleReg || a[0] || "MY-CAR").toUpperCase();
    const settings =
      matchedMapping ?? te.vehicleMappings?.find(({ vehicleReg }) => vehicleReg === plate);
    const isStarted = startGpsTrip(
      newGpsTrip(
        lastKnownOdoForVehicle(plate) || 0,
        { latitude: 0, longitude: 0, address: "Acquiring GPS location..." },
        {
          tripType: settings?.defaultTripType || te.defaultTripType || "work",
          registrationNumber: plate,
          triggerSource: "bluetooth",
        },
      ),
    );
    if (isStarted) {
      const device = matchedMapping?.deviceName || Y;
      showNotification(
        `🚗 Connected to Car${device ? ` (${device})` : ""}! Auto-tracking started for ${plate}`,
        "success",
      );
    }
  };
  // The car was only switched on for a moment. Such a trip is dropped, unless the driver has already
  // entered something. Tells whether it is.
  const dropFalseStart = (stopped) => {
    if (!isFalseStart(stopped) || reviewedTrip.current) {
      return false;
    }
    setE((running) => (running?.id === stopped.id ? null : running));
    showNotification("The car did not move, so no trip was saved.", "success");
    return true;
  };
  // Saves a trip whose drive is over, as it is. The driver can review it later.
  const saveDrive = (stopped) => {
    const trip = reviewedTrip.current ?? completedTrip(stopped);
    if (!onSave(trip)) {
      return;
    }
    const { isHomeTrip } = classifyHomeWorkTrip(trip.startLocation, trip.endLocation);
    showNotification(
      isHomeTrip && trip.tripType === "personal"
        ? `🚗 Car Disconnected — Saved as Personal (Home Commute, ${trip.distance} ${b})`
        : `🚗 Car Disconnected — Trip saved (${trip.distance} ${b})`,
      "success",
    );
  };
  // Tells the driver that a trip has ended and waits to be saved.
  const announceReview = async (stopped) => {
    const trip = completedTrip(stopped);
    const { endLocation } = trip;
    const address =
      endLocation &&
      (await Promise.race([
        reverseGeocode(endLocation.latitude, endLocation.longitude),
        new Promise((resolve) => setTimeout(resolve, 5000)),
      ]));
    notifyTripEnded({ ...trip, endLocation: { ...endLocation, address } }, b, { isSaved: false });
  };
  // Ends the trip because the car has disconnected or a link was opened.
  const Zr = async () => {
    const trip = logbook.getState().activeTrip;
    if (!trip) {
      showNotification("No active trip to end.", "error");
      return;
    }
    if (trip.trackingMode !== "gps") {
      ot();
      return;
    }
    // It has ended already.
    if (trip.stop) {
      return;
    }
    playStopTone();
    vibrate("stop");
    // The end counts from now on, also when the phone falls asleep before it knows where it is.
    const { id } = trip;
    const fix = newestFix.current;
    const time = Date.now();
    setE((running) =>
      running?.id === id ? stopTrip(running, fix, b, { time, byCar: true }) : running,
    );
    if (!hasFreshPosition()) {
      const needsReview = !te.autoEndTrip && !isFalseStart(logbook.getState().activeTrip);
      setEndingId(needsReview ? null : id);
      await refreshPosition(id);
    }
    automation.current.endDrive(id);
  };
  const endDrive = (id) => {
    setEndingId(null);
    const trip = logbook.getState().activeTrip;
    // The car may have connected again meanwhile, or the driver has ended the trip or goes on.
    if (trip?.id !== id || !trip.stop?.byCar) {
      return;
    }
    if (dropFalseStart(trip)) {
      return;
    }
    if (te.autoEndTrip) {
      saveDrive(trip);
    } else {
      showNotification("🚗 Car Disconnected — Review and save your trip", "success");
      announceReview(trip);
    }
    const vehicle = trip.registrationNumber || te.vehicleReg || a[0];
    if (!vehicle) {
      return;
    }
    const { trips } = logbook.getState();
    const { isOverdue, daysSinceLastCalibration } = getCalibrationStatus(vehicle, trips);
    if (isOverdue) {
      setTimeout(() => {
        notifyCalibrationDue(vehicle, daysSinceLastCalibration);
        if (te.autoEndTrip) {
          showNotification(
            `⚠️ ${vehicle} is due for monthly odometer calibration (${daysSinceLastCalibration} days since last sync)`,
            "error",
          );
        }
      }, 1200);
    }
  };
  const onViewMap = (D) => {
    setJe(D);
    setBe(true);
  };
  const onViewAllMap = () => {
    if (s.length > 0) {
      setJe(s[0]);
      setBe(true);
    } else {
      showNotification("No trips recorded yet to show on map.", "error");
    }
  };
  // The map shows the trip as it is now: running, saved, or just opened from the list.
  const mapTrip = [e, ...s].find((trip) => trip && trip.id === je?.id) || je || e || s[0] || null;
  // The tags from the map go to the trip as it is now. The map may have been open for a while.
  const onUpdateTrip = ({ id, tripType, clientName, notes }) => {
    const tagged = (trip) => (trip?.id === id ? { ...trip, tripType, clientName, notes } : trip);
    changeTrips((log) => ({
      trips: log.trips.map(tagged),
      activeTrip:
        log.activeTrip?.id === id
          ? { ...tagged(log.activeTrip), tripTypeChosen: true }
          : log.activeTrip,
    }));
  };
  const ot = () => {
    setM("end");
    setPrefilledValue(null);
    setU(true);
  };
  const onAddVehicle = (D) => {
    if (!D) {
      return;
    }
    const Y = D.toUpperCase();
    logbook.change(({ vehicles }) => ({
      vehicles: vehicles.includes(Y) ? vehicles : [...vehicles, Y].sort(),
    }));
  };
  const onDeleteVehicle = (D) => {
    logbook.change(({ vehicles }) => ({ vehicles: vehicles.filter((Q) => Q !== D) }));
    if (logbook.getState().vehicles.includes(D)) {
      showNotification(`${D} has trips in the logbook, so it stays in the list.`, "error");
    }
  };
  const onEditVehicle = (D, Y) => {
    const Q = D.toUpperCase();
    const $ = Y.trim().toUpperCase();
    const renamed = (trip) =>
      trip?.registrationNumber?.toUpperCase() === Q ? { ...trip, registrationNumber: $ } : trip;
    changeTrips((log) => ({
      vehicles: [...new Set(log.vehicles.map((ge) => (ge === Q ? $ : ge)))].sort(),
      trips: log.trips.map(renamed),
      activeTrip: renamed(log.activeTrip),
      readings: renameReading(log.readings, Q, $),
    }));
    // The Bluetooth device, the calibration and the filter of the list belong to the car too.
    const config = renameVehicleInConfig(te, Q, $);
    if (config !== te) {
      onSaveBluetoothConfig(config);
    }
    renameCalibration(Q, $);
    setDt((vehicle) => (vehicle === Q ? $ : vehicle));
    if (Q !== $) {
      showNotification(
        `${Q} is now ${$}. If an automation uses its start link, copy that link again.`,
      );
    }
  };
  const onSaveBluetoothConfig = (D) => {
    setTe(D);
    saveBluetoothConfig(D);
  };
  // A copy of the logbook in the connected folder. Like the snapshots it has no photos.
  const writeFolderCopy = async () => {
    const log = logbook.getState();
    if (log.trips.length === 0) {
      return;
    }
    const copy = createBackup({
      ...log,
      trips: log.trips.map(withoutPhotos),
      activeTrip: log.activeTrip && withoutPhotos(log.activeTrip),
    });
    const { success, error } = await writeBackupToFolder(copy, true);
    if (success) {
      setRr(false);
      setExternalBackups(await listFolderBackups());
    } else if (error === "permission") {
      setRr(true);
    }
  };
  const bt = (D, Y, Q, clientName_1, J, X) => {
    if (X) {
      onAddVehicle(X);
    }
    if (m === "start") {
      const gap = X && findGap(X, D);
      if (gap) {
        setHn({
          value: D,
          imageUrl: Y,
          notes: Q,
          clientName: clientName_1,
          tripType: J,
          registrationNumber: X,
        });
        setEn(gap);
        setU(false);
        setHi(true);
        return;
      }
      Gr({
        value: D,
        imageUrl: Y,
        notes: Q,
        clientName: clientName_1,
        tripType: J,
        registrationNumber: X,
      });
    } else {
      if (!e) {
        setU(false);
        showNotification("No active trip to end.", "error");
        return;
      }
      const ge = {
        value: D,
        timestamp: new Date().toISOString(),
        imageUrl: Y,
      };
      const Se = e.start.value;
      const We = Math.round((D - Se) * 100) / 100;
      const notes = Q || e.notes;
      const clientName = clientName_1 || e.clientName;
      const Pe = J || e.tripType || "work";
      const registrationNumber = X || e.registrationNumber;
      const Ne = {
        ...e,
        start: {
          ...e.start,
          value: Se,
        },
        end: ge,
        distance: We < 0 ? 0 : We,
        status: "completed",
        verificationStatus: "pending",
        notes,
        clientName,
        tripType: Pe,
        registrationNumber,
      };
      setU(false);
      finishTrip(Ne);
    }
  };
  const Gr = (D) => {
    const Y = {
      value: D.value,
      timestamp: new Date().toISOString(),
      imageUrl: D.imageUrl,
    };
    const Q = {
      id: newId(),
      start: Y,
      status: "active",
      notes: D.notes,
      clientName: D.clientName,
      tripType: D.tripType || "work",
      registrationNumber: D.registrationNumber,
    };
    startTrip(Q);
    setU(false);
  };
  const Ks = () => {
    setWs(false);
    if (ve && ve.end) {
      if (g === "gps") {
        set_(true);
      } else {
        setM("start");
        setPrefilledValue(ve.end.value);
        setU(true);
      }
    }
  };
  const onIgnore = () => {
    setHi(false);
    if (hn) {
      Gr(hn);
      setHn(null);
    }
  };
  const onAddMissed = () => {
    setHi(false);
    if (!En) {
      return;
    }
    const D = {
      id: newId(),
      status: "completed",
      start: {
        value: En.lastOdo,
        timestamp: En.lastTime,
      },
      end: {
        value: En.currentOdo,
        timestamp: En.time,
        imageUrl: hn?.imageUrl,
      },
      distance: En.gap,
      tripType: "work",
      registrationNumber: En.vehicle,
      notes: "Missed trip automatically detected",
      clientName: "",
    };
    setInitialTrip(D);
    setYe(true);
  };
  const onCancel = () => {
    setU(false);
    setPrefilledValue(null);
  };
  const ir = () => {
    const { id } = e;
    setQuestion({
      title: "Discard this trip?",
      lines: ["The running trip will be deleted. This cannot be undone."],
      choices: [
        {
          label: "Discard Trip",
          isDanger: true,
          run: () => {
            setE((trip) => (trip?.id === id ? null : trip));
            showNotification("Trip discarded", "success");
          },
        },
      ],
    });
  };
  const onAddManual = () => {
    setInitialTrip(null);
    setYe(true);
  };
  const onEdit = (D) => {
    // A car of the samples must not become one of the user's cars.
    setInitialTrip(isSampleTrip(D) ? { ...D, registrationNumber: "" } : D);
    setYe(true);
  };
  const qr = (D) => {
    if (isSampleTrip({ id: D })) {
      logbook.change(() => ({ ownData: true }));
    } else {
      changeTrips((log) => ({ trips: log.trips.filter((Q) => Q.id !== D) }));
    }
    setYe(false);
  };
  const Zn = (D) => {
    const trip = isSampleTrip(D) ? ownTripFromSample(D, newId()) : D;
    changeTrips((log) => ({ trips: withTrip(log.trips, trip) }));
  };
  const onClose = () => {
    setYe(false);
    if (hn) {
      Gr(hn);
      setHn(null);
    }
  };
  const onExport = () => {
    const text = buildLogbookCsv({
      trips: s,
      filterType: ze,
      vehicle: dt,
      startDate: Je,
      endDate: mt,
      distanceUnit: b,
      language: navigator.language,
    });
    if (text === null) {
      alert("No trips match the current date/vehicle filters to export.");
      return;
    }
    downloadFile(`easylog_logbook_${localDay()}.csv`, text, "text/csv;charset=utf-8");
  };
  const downloadBackup = (name, content) =>
    downloadFile(name, JSON.stringify(content, null, 2), "application/json");
  const onExportBackup = () =>
    downloadBackup(`easylog-backup-${localDay()}.json`, createBackup(logbook.getState()));
  const onArchiveAndReset = () => {
    try {
      downloadBackup(
        `easylog-archive-${localDay()}.json`,
        createBackup(logbook.getState(), readSettings(localStorage)),
      );
    } catch {
      alert("Failed to generate archive. Data was NOT reset.");
      return;
    }
    logbook.change(
      (log) => ({ trips: [], activeTrip: null, snapshots: [], readings: lastReadings(log) }),
      { snapshot: "none" },
    );
    setXe(false);
    showNotification("System archived and reset successfully.", "success");
  };
  // Restoring always asks first. The current trips are kept as a snapshot, or nothing changes.
  const askToRestore = (backup, doneText) => {
    const restore = () => {
      const isStored = changeTrips((log) => restoreBackup(log, backup), {
        snapshot: "before",
        settings: backup.settings,
      });
      if (!isStored) {
        alert(
          "Nothing was restored. The storage is too full to keep a copy of your current trips.",
        );
        return;
      }
      if (backup.settings) {
        setG(readTrackingMode());
        setZ(isSwitchedOn(WAKE_LOCK_KEY));
        setG_1(isSwitchedOn(HIGH_ACCURACY_KEY));
        setTe(loadBluetoothConfig());
        setSe(localStorage.getItem(PASSENGER_MODE_KEY) === "true");
      }
      setXe(false);
      showNotification(doneText, "success");
    };
    setQuestion({
      title: "Restore this backup?",
      lines: describeRestore(logbook.getState(), backup),
      choices: [{ label: "Restore", run: restore }],
    });
  };
  const snapshotFile = ({ timestamp, data, unit }) => ({
    ...createBackup({ trips: data, activeTrip: null, vehicles: [], unit }),
    timestamp,
  });
  const onRestoreSnapshot = async (D, Y) => {
    const backup = readBackup(Y ? await readFolderBackup(D.id) : snapshotFile(D));
    if (backup) {
      askToRestore(backup, Y ? "External snapshot restored" : "Snapshot restored successfully");
    } else {
      showNotification("Failed to load external file", "error");
    }
  };
  const onDownloadSnapshot = async (D) => {
    const content = D.data ? snapshotFile(D) : await readFolderBackup(D.id);
    if (content) {
      downloadBackup(`easylog-snapshot-${localDay(new Date(D.timestamp))}.json`, content);
    } else {
      showNotification("Failed to load external file", "error");
    }
  };
  const onRestoreFile = async (D) => {
    const backup = readBackup(
      await D.text()
        .then(JSON.parse)
        .catch(() => null),
    );
    if (backup) {
      askToRestore(
        backup,
        backup.settings ? "Full archive restored successfully" : "Trips restored successfully",
      );
    } else {
      alert("Invalid backup file format.");
    }
  };
  // Saved numbers are never relabelled without asking.
  const onDistanceUnitChange = (unit) => {
    const { trips, activeTrip, unit: current } = logbook.getState();
    if (unit === current) {
      return;
    }
    const count = trips.length + (activeTrip ? 1 : 0);
    const inNewUnit = (log) => ({
      unit,
      trips: log.trips.map((trip) => convertTrip(trip, log.unit, unit)),
      activeTrip: convertTrip(log.activeTrip, log.unit, unit),
      readings: convertReadings(log.readings, log.unit, unit),
    });
    if (count === 0) {
      logbook.change(inNewUnit);
      return;
    }
    const [from, to] = unit === "mi" ? ["kilometers", "miles"] : ["miles", "kilometers"];
    const convert = () => {
      const isStored = changeTrips(inNewUnit, { snapshot: "before" });
      if (isStored) {
        showNotification(`Saved trips converted to ${to}`, "success");
      } else {
        alert("Nothing was converted. The storage is too full to keep a copy of your trips.");
      }
    };
    setQuestion({
      title: `Switch to ${to}?`,
      lines: [
        `${count === 1 ? "1 trip is" : `${count} trips are`} saved in ${from}.`,
        "Converting changes the distances and odometer readings. A snapshot is taken first.",
        `Keep the numbers only if they were always meant as ${to}.`,
      ],
      choices: [
        { label: `Convert to ${to}`, run: convert },
        {
          label: "Keep the numbers, change the label",
          run: () => {
            logbook.change(() => ({ unit }));
            showNotification(`Saved numbers now count as ${to}`, "success");
          },
        },
      ],
    });
  };
  const onConnectFolder = async () => {
    if (!(await connectBackupFolder())) {
      return false;
    }
    await writeFolderCopy();
    await loadBackupFolder();
    showNotification("Backup folder connected", "success");
    return true;
  };
  const onDisconnectFolder = async () => {
    await disconnectBackupFolder();
    setPt(false);
    setConnectedFolderName(null);
    setExternalBackups([]);
    setRr(false);
    showNotification("Disconnected from backup folder", "success");
  };
  const onInstall = () => {
    if (un) {
      un.prompt();
      un.userChoice.then((D) => {
        if (D.outcome === "accepted") {
          setUn(null);
        }
      });
    }
  };
  automation.current = {
    start: Un,
    end: Zr,
    endDrive,
    setPassengerMode: onPassengerModeToggle,
    calibrate: (vehicle) => Gs(vehicle || a[0] || ""),
  };
  return (
    <div className="min-h-screen bg-gray-50 text-gray-900 pb-20 font-sans">
      {js && (
        <div
          className={`fixed bottom-4 left-1/2 -translate-x-1/2 z-[60] px-4 py-3 rounded-xl shadow-lg flex items-center animate-fade-in-up ${js.type === "success" ? "bg-gray-900 text-white" : "bg-red-600 text-white"}`}
        >
          {js.type === "success" ? (
            <CircleCheck size={18} className="mr-2 text-green-400" />
          ) : (
            <CircleAlert size={18} className="mr-2" />
          )}
          <span className="text-sm font-medium">{js.message}</span>
        </div>
      )}
      <header className="bg-white shadow-sm sticky top-0 z-20 safe-area-top">
        <div className="max-w-md mx-auto px-4 py-4 flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <div className="bg-indigo-600 p-2 rounded-lg text-white shadow-md shadow-indigo-200">
              <CarFront size={20} />
            </div>
            <div>
              <h1 className="text-xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-indigo-600 to-purple-600">
                EasyLog
              </h1>
              <div className="text-[10px] text-gray-400 font-medium leading-none">
                Smart Mileage Tracker
              </div>
            </div>
          </div>
          <div className="flex items-center space-x-1.5">
            <InstallAppButton variant="header" />
            <button
              onClick={() => Gs()}
              className={`p-2 rounded-full transition relative ${overdueVehicles.length > 0 ? "text-amber-700 bg-amber-100 hover:bg-amber-200 animate-pulse" : "text-gray-500 hover:text-amber-700 hover:bg-amber-50"}`}
              title={
                overdueVehicles.length > 0
                  ? `ATO Monthly Calibration Due for ${overdueVehicles[0].vehicleReg}`
                  : "ATO Odometer Calibration & Cluster Alignment"
              }
            >
              <Gauge size={20} />
              {overdueVehicles.length > 0 && (
                <span className="absolute -top-1 -right-1 bg-amber-600 text-white text-[9px] font-bold h-4 w-4 rounded-full flex items-center justify-center shadow-xs">
                  !
                </span>
              )}
            </button>
            {unverifiedTrips.length > 0 && (
              <button
                onClick={() => setGe(true)}
                className="p-2 text-amber-600 bg-amber-50 hover:bg-amber-100 rounded-full transition relative"
                title={`${unverifiedTrips.length} trip(s) require verification`}
              >
                <FileCheck size={20} />
                <span className="absolute -top-1 -right-1 bg-amber-500 text-white text-[10px] font-bold h-4 w-4 rounded-full flex items-center justify-center shadow-xs animate-pulse">
                  {unverifiedTrips.length}
                </span>
              </button>
            )}
            <button
              onClick={() => sr("guide")}
              className="p-2 text-gray-500 hover:text-indigo-600 hover:bg-gray-100 rounded-full transition"
              title="User Guide & Help"
            >
              <BookOpen size={20} />
            </button>
            {rr && (
              <button
                onClick={() => sr("data")}
                className="p-2 text-orange-500 bg-orange-50 hover:bg-orange-100 rounded-full transition animate-pulse"
                title="Backup Paused - Reconnect"
              >
                <HardDrive size={20} />
              </button>
            )}
            <button
              onClick={() => sr("setup")}
              className="p-2 text-gray-500 hover:text-indigo-600 hover:bg-gray-100 rounded-full transition"
              title="Settings"
            >
              <Settings size={20} />
            </button>
          </div>
        </div>
      </header>
      <main className="max-w-md mx-auto px-4 py-6 space-y-6">
        <StorageBanner saving={saving} onOpenBackup={() => sr("data")} />
        {!Ql && overdueVehicles.length > 0 && (
          <CalibrationDueBanner
            overdueVehicles={overdueVehicles}
            onOpenCalibration={(D) => Gs(D)}
            onDismiss={() => setQl(true)}
          />
        )}
        {unverifiedTrips.length > 0 && (
          <div
            onClick={() => setGe(true)}
            className="bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 rounded-2xl p-4 text-white shadow-md shadow-amber-500/20 border border-amber-400/30 flex flex-wrap items-start justify-between gap-3 cursor-pointer hover:shadow-lg transition-all transform hover:-translate-y-0.5 group animate-fade-in"
          >
            <div className="flex flex-1 items-start space-x-3">
              <div className="p-2 bg-white/20 backdrop-blur-md rounded-xl shrink-0 mt-0.5 group-hover:scale-105 transition-transform">
                <FileCheck size={20} className="text-white" />
              </div>
              <div className="space-y-1">
                <div className="font-bold text-sm leading-tight flex items-center gap-1.5">
                  <span>
                    You have {unverifiedTrips.length} trip
                    {unverifiedTrips.length === 1 ? "" : "s"} logged that require verification.
                  </span>
                </div>
                <p className="text-xs text-amber-100 leading-snug">
                  Take a minute to check personal/business classification and trip reasons before
                  committing to your final logbook.
                </p>
                <div className="text-[10px] text-amber-200 font-medium flex items-center pt-0.5">
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-200 mr-1.5 animate-ping" />
                  <span>Included in summary total for live calculations</span>
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={(D) => {
                D.stopPropagation();
                setGe(true);
              }}
              className="px-3 py-2 bg-white hover:bg-amber-50 text-amber-900 font-bold text-xs rounded-xl shadow-xs transition shrink-0 flex items-center space-x-1 whitespace-nowrap active:scale-95 self-center ml-auto"
            >
              <span>Review & Commit ({unverifiedTrips.length})</span>
              <ArrowRight size={13} />
            </button>
          </div>
        )}
        <section>
          {e ? (
            e.trackingMode === "gps" ? (
              <LiveTrackingHud
                trip={e}
                currentSpeed={currentSpeed}
                trackedDistance={R}
                durationSeconds={durationSeconds}
                currentLocation={S}
                gpsAccuracy={gpsAccuracy}
                isWakeLockActive={isWakeLockActive}
                distanceUnit={b}
                isStationary={isStationary}
                onEndTrip={onEndTrip}
                onAbortTrip={() => ir()}
                onOpenMap={() => onViewMap(e)}
              />
            ) : (
              <div className="relative bg-white rounded-2xl shadow-lg border-l-4 border-indigo-500 overflow-hidden transform transition-all hover:shadow-xl">
                <button
                  onClick={ir}
                  className="absolute top-2 right-2 p-2 text-gray-300 hover:text-red-500 transition-colors z-10"
                  title="Discard Trip"
                >
                  <X size={20} />
                </button>
                <div className="p-6">
                  <div className="flex justify-between items-start mb-4">
                    <div>
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-800 animate-pulse">
                        ● Trip in Progress
                      </span>
                      <h2 className="text-xl font-bold text-gray-900 mt-2">Current Trip</h2>
                      <div className="flex flex-wrap gap-2 mt-2">
                        {e.tripType && (
                          <div
                            className={`flex items-center text-xs font-semibold px-2 py-1 rounded-md ${e.tripType === "personal" ? "bg-green-50 text-green-700" : "bg-indigo-50 text-indigo-700"}`}
                          >
                            {e.tripType === "personal" ? (
                              <User size={12} className="mr-1" />
                            ) : (
                              <Briefcase size={12} className="mr-1" />
                            )}
                            {e.tripType === "personal" ? "Personal" : "Work"}
                          </div>
                        )}
                        {e.registrationNumber && (
                          <div className="text-xs font-mono text-gray-600 bg-gray-100 px-2 py-1 rounded border border-gray-200">
                            {e.registrationNumber}
                          </div>
                        )}
                      </div>
                      {e.clientName && (
                        <div className="flex items-center mt-2 text-sm text-gray-600">
                          <Briefcase size={14} className="mr-1.5 text-gray-400" />
                          {e.clientName}
                        </div>
                      )}
                    </div>
                    <div className="text-right mt-6">
                      <div className="text-xs text-gray-400 uppercase tracking-wide">
                        Started at
                      </div>
                      <div className="text-xl font-mono font-bold text-gray-800">
                        {formatOdometer(e.start.value)} {b}
                      </div>
                      {!e.start.imageUrl && (
                        <div className="text-[10px] text-gray-400 mt-1 font-medium bg-gray-100 px-1 rounded inline-block">
                          Entered Manually
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="mt-6 flex gap-3">
                    <button
                      onClick={ot}
                      className="flex-1 bg-red-50 text-red-600 hover:bg-red-100 py-3 rounded-xl font-semibold flex items-center justify-center transition"
                    >
                      <Square size={18} className="mr-2" />
                      End Trip
                    </button>
                  </div>
                </div>
              </div>
            )
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between px-1">
                <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">
                  Tracking Mode
                </span>
                <div className="flex bg-gray-200/80 p-0.5 rounded-xl text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => setG("gps")}
                    className={`px-3 py-1.5 rounded-lg flex items-center transition-all ${g === "gps" ? "bg-white text-emerald-700 shadow-sm" : "text-gray-500 hover:text-gray-800"}`}
                  >
                    <Navigation size={12} className="mr-1.5 text-emerald-600" />
                    Automatic GPS
                  </button>
                  <button
                    type="button"
                    onClick={() => setG("camera")}
                    className={`px-3 py-1.5 rounded-lg flex items-center transition-all ${g === "camera" ? "bg-white text-indigo-700 shadow-sm" : "text-gray-500 hover:text-gray-800"}`}
                  >
                    <Camera size={12} className="mr-1.5 text-indigo-600" />
                    Camera Only
                  </button>
                </div>
              </div>
              {se && (
                <div className="bg-amber-500/15 border border-amber-500/40 rounded-2xl p-3.5 flex items-center justify-between text-xs text-amber-900 animate-fade-in shadow-xs">
                  <div className="flex items-center space-x-2.5">
                    <div className="p-1.5 bg-amber-500 text-white rounded-lg shrink-0">
                      <UserX size={16} />
                    </div>
                    <div>
                      <div className="font-bold text-amber-950">Passenger Mode Active</div>
                      <div className="text-[11px] text-amber-800">
                        Auto-tracking paused (travelling as a passenger)
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onPassengerModeToggle(false)}
                    className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white font-semibold text-[11px] rounded-lg transition shrink-0"
                  >
                    Turn Off
                  </button>
                </div>
              )}
              <div className="bg-gradient-to-r from-blue-50/80 to-indigo-50/60 border border-blue-200/70 rounded-2xl p-3 flex items-center justify-between shadow-xs">
                <button
                  type="button"
                  onClick={() => setC(true)}
                  className="flex items-center space-x-2.5 text-left group overflow-hidden pr-2"
                >
                  <div className="p-2 bg-blue-600 text-white rounded-xl shadow-xs group-hover:scale-105 transition-transform shrink-0">
                    <Bluetooth size={16} />
                  </div>
                  <div className="overflow-hidden">
                    <div className="text-xs font-bold text-gray-900 flex items-center space-x-1.5">
                      <span className="truncate">Car Bluetooth Auto-Start</span>
                      <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 shrink-0">
                        {te.deviceName ? te.deviceName : "Setup"}
                      </span>
                    </div>
                    <p className="text-[10px] text-gray-500 truncate">
                      {te.deviceName
                        ? `Tracks only in your car (${te.vehicleReg || "All"}) • Passenger rides ignored`
                        : "Only track in your car • Ignores passenger rides"}
                    </p>
                  </div>
                </button>
                <div className="flex items-center space-x-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onPassengerModeToggle(!se)}
                    className={`px-2 py-1.5 rounded-lg border text-[10px] font-semibold flex items-center transition ${se ? "bg-amber-100 border-amber-300 text-amber-800 shadow-xs" : "bg-white border-gray-200 text-gray-600 hover:bg-gray-50"}`}
                    title="Toggle Passenger Mode (disables tracking while in friends' cars or buses)"
                  >
                    <UserX size={12} className="mr-1" />
                    Passenger
                  </button>
                  <button
                    type="button"
                    onClick={() => setC(true)}
                    className="p-1.5 text-gray-400 hover:text-blue-600 hover:bg-white rounded-lg transition"
                    title="Configure Car Bluetooth & Routines"
                  >
                    <Settings size={14} />
                  </button>
                </div>
              </div>
              {g === "gps" ? (
                <button
                  onClick={ta}
                  className="w-full bg-white rounded-2xl shadow-sm border-2 border-dashed border-emerald-300 p-8 flex flex-col items-center justify-center hover:border-emerald-500 hover:bg-emerald-50/40 transition group"
                >
                  <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mb-4 group-hover:scale-110 transition-transform shadow-sm">
                    <Navigation size={32} />
                  </div>
                  <span className="text-lg font-bold text-gray-800">Start GPS Trip</span>
                  <span className="text-sm text-gray-500 mt-1">
                    Automatic live distance tracking
                  </span>
                </button>
              ) : (
                <button
                  onClick={ta}
                  className="w-full bg-white rounded-2xl shadow-sm border-2 border-dashed border-indigo-200 p-8 flex flex-col items-center justify-center hover:border-indigo-400 hover:bg-indigo-50 transition group"
                >
                  <div className="w-16 h-16 bg-indigo-100 text-indigo-600 rounded-full flex items-center justify-center mb-4 group-hover:scale-110 transition-transform shadow-sm">
                    <Play size={32} className="ml-1" />
                  </div>
                  <span className="text-lg font-bold text-gray-800">Start New Trip</span>
                  <span className="text-sm text-gray-500 mt-1">Tap to scan odometer</span>
                </button>
              )}
            </div>
          )}
        </section>
        <TripList
          trips={s}
          sampleTrips={ownData ? [] : SAMPLE_TRIPS}
          activeTrip={e}
          onExport={onExport}
          onEdit={onEdit}
          onAddManual={onAddManual}
          filterType={ze}
          onFilterTypeChange={setZe}
          startDate={Je}
          onStartDateChange={setPickedStart}
          endDate={mt}
          onEndDateChange={(day) => setPickedEnd(day === today ? null : day)}
          vehicles={a}
          filterRego={dt}
          onFilterRegoChange={setDt}
          distanceUnit={b}
          onViewMap={onViewMap}
          onViewAllMap={onViewAllMap}
          onOpenVerificationQueue={() => setGe(true)}
        />
        <footer className="pt-2 pb-6 text-center text-xs text-gray-400 space-y-2">
          <div className="flex items-center justify-center space-x-3">
            <button
              onClick={() => sr("guide")}
              className="hover:text-indigo-600 font-medium transition flex items-center"
            >
              <BookOpen size={12} className="mr-1" />
              User Guide
            </button>
            <span>•</span>
            <button
              onClick={() => sr("automation")}
              className="hover:text-indigo-600 font-medium transition flex items-center"
            >
              <Zap size={12} className="mr-1 text-amber-500" />
              GPS & BT Automation
            </button>
            <span>•</span>
            <button
              onClick={() => sr("about")}
              className="hover:text-indigo-600 font-medium transition flex items-center"
            >
              <Info size={12} className="mr-1" />
              v2.0.0
            </button>
          </div>
          <p className="text-[10px] text-gray-400">EasyLog • Logbook stored on this device</p>
        </footer>
      </main>
      <MissedTripModal
        isOpen={Hi}
        onClose={() => {
          setHi(false);
          setHn(null);
        }}
        onAddMissed={onAddMissed}
        onIgnore={onIgnore}
        data={En}
        isNextTripWaiting={!!hn}
        distanceUnit={b}
      />
      {Ws && (
        <div className="fixed inset-0 bg-black/60 z-[70] flex items-center justify-center p-4 backdrop-blur-sm animate-fade-in">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden p-6 space-y-5">
            <div className="flex items-center justify-center mb-2">
              {saving === "full" ? (
                <div className="text-red-600 bg-red-100 p-3 rounded-full">
                  <CircleAlert size={32} />
                </div>
              ) : (
                <div className="text-green-600 bg-green-100 p-3 rounded-full">
                  <CircleCheck size={32} />
                </div>
              )}
            </div>
            <div className="text-center">
              <h3 className="text-xl font-bold text-gray-800">
                {saving === "full" ? "Trip Not Saved Yet" : "Trip Saved!"}
              </h3>
              <p className="text-gray-500 text-sm mt-1">
                {saving === "full"
                  ? "The storage is full. Keep the app open and make room first."
                  : "Your trip has been logged successfully."}
              </p>
            </div>
            <div className="space-y-3 pt-2">
              <button
                onClick={Ks}
                className="w-full py-3 bg-indigo-600 text-white font-bold rounded-xl shadow-lg shadow-indigo-200 hover:bg-indigo-700 transition flex items-center justify-center"
              >
                <CornerDownRight size={18} className="mr-2" />
                Start Next Trip
              </button>
              <button
                onClick={() => setWs(false)}
                className="w-full py-3 bg-white border border-gray-200 text-gray-700 font-semibold rounded-xl hover:bg-gray-50 transition"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
      {_ && (
        <StartTripModal
          isOpen={_}
          onClose={() => set_(false)}
          onStartGpsTrip={onStartGpsTrip}
          vehicles={a}
          onAddVehicle={onAddVehicle}
          lastKnownOdoForVehicle={lastKnownOdoForVehicle}
          distanceUnit={b}
        />
      )}
      {e?.stop && e.id !== endingId && (
        <TripSummaryModal
          key={e.id}
          trip={completedTrip(e)}
          distanceUnit={b}
          allTrips={s}
          reviewedTrip={reviewedTrip}
          onSave={onSave}
          onCancel={() => setE((trip) => trip && resumeTrip(trip))}
        />
      )}
      {u && (
        <OdometerScanner
          mode={m}
          onScanComplete={bt}
          onCancel={onCancel}
          initialData={m === "end" ? e : null}
          vehicles={a}
          onAddVehicle={onAddVehicle}
          distanceUnit={b}
          prefilledValue={prefilledValue}
        />
      )}
      <TripEditor
        isOpen={ye}
        onClose={onClose}
        onSave={Zn}
        onDelete={qr}
        initialTrip={initialTrip}
        vehicles={a}
        distanceUnit={b}
        allTrips={s}
      />
      <SettingsModal
        isOpen={Xe}
        onClose={() => setXe(false)}
        initialTab={initialTab}
        backups={zt}
        externalBackups={externalBackups}
        hasExternalStorage={pt}
        connectedFolderName={connectedFolderName}
        onConnectFolder={onConnectFolder}
        onRefreshExternal={() => listFolderBackups().then(setExternalBackups)}
        onRestoreSnapshot={onRestoreSnapshot}
        onDownloadSnapshot={onDownloadSnapshot}
        onExportBackup={s.length > 0 || e ? onExportBackup : null}
        onRestoreFile={onRestoreFile}
        installPrompt={un}
        onInstall={onInstall}
        onArchiveAndReset={onArchiveAndReset}
        vehicles={a}
        onAddVehicle={onAddVehicle}
        onDeleteVehicle={onDeleteVehicle}
        onEditVehicle={onEditVehicle}
        distanceUnit={b}
        onDistanceUnitChange={onDistanceUnitChange}
        onDisconnectFolder={onDisconnectFolder}
        trackingMode={g}
        onTrackingModeChange={setG}
        keepScreenAwake={z}
        onKeepScreenAwakeChange={setZ}
        highAccuracy={G}
        onHighAccuracyChange={setG_1}
        bluetoothConfig={te}
        onOpenBluetoothSetup={() => {
          setXe(false);
          setC(true);
        }}
        passengerMode={se}
        onPassengerModeToggle={onPassengerModeToggle}
        isTripActive={!!e}
        onSimulateConnect={() => automation.current.start()}
        onSimulateDisconnect={() => automation.current.end()}
        onOpenCalibration={(D) => Gs(D)}
        showNotification={showNotification}
      />
      {C && (
        <BluetoothSetupModal
          isOpen={C}
          onClose={() => setC(false)}
          config={te}
          onSaveConfig={onSaveBluetoothConfig}
          vehicles={a}
          onAddVehicle={onAddVehicle}
          isTripActive={!!e}
          onSimulateDisconnect={() => automation.current.end()}
          showNotification={showNotification}
        />
      )}
      {Ge && (
        <VerificationQueue
          isOpen={Ge}
          onClose={() => setGe(false)}
          unverifiedTrips={unverifiedTrips}
          vehicles={a}
          distanceUnit={b}
          onEditTrips={onEditTrips}
          onDeleteTrip={qr}
          onViewMap={onViewMap}
          onOpenFullEditor={({ id }) => {
            setGe(false);
            onEdit(logbook.getState().trips.find((trip) => trip.id === id));
          }}
          showNotification={showNotification}
        />
      )}
      {/* After the queue, so that a map opened from there is on top of it. */}
      {be && (
        <RouteMapModal
          isOpen={be}
          onClose={() => setBe(false)}
          trip={mapTrip}
          allTrips={s}
          distanceUnit={b}
          onUpdateTrip={mapTrip && isSampleTrip(mapTrip) ? null : onUpdateTrip}
          showNotification={showNotification}
        />
      )}
      {Ot && (
        <CalibrationModal
          isOpen={Ot}
          onClose={() => setOt(false)}
          vehicles={a}
          selectedVehicle={selectedVehicle}
          history={s}
          readings={readings}
          onSaveCalibrationTrip={(D) => {
            Zn(D);
            setQl(false);
          }}
          lastKnownOdoForVehicle={lastKnownOdoForVehicle}
          distanceUnit={b}
          showNotification={showNotification}
        />
      )}
      {question && <ConfirmDialog {...question} onClose={() => setQuestion(null)} />}
      <OfflineBanner />
    </div>
  );
}
