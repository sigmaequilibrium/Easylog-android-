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
import { repairAddresses } from "./services/addressRepair";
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
  renameCalibration,
} from "./services/calibration";
import {
  playStartTone,
  playStopTone,
  releaseWakeLock,
  requestWakeLock,
  vibrate,
} from "./services/deviceFeedback";
import { isPlaceholderAddress, reverseGeocode } from "./services/geocoding";
import { classifyHomeWorkTrip, isNearPlace, loadHomeWorkConfig } from "./services/homeWork";
import { getCurrentPosition, haversineDistance } from "./services/location";
import { logbook } from "./services/logbook";
import { notifyCalibrationDue } from "./services/notifications";
import { SAMPLE_TRIPS, isSampleTrip, ownTripFromSample } from "./services/sampleTrips";
import { withoutPhotos } from "./services/trips";
import { buildLogbookCsv } from "./utils/csv";
import { financialYearStart, localDay } from "./utils/dates";
import { downloadFile } from "./utils/download";
import { formatDistance, formatOdometer } from "./utils/format";
import { newId } from "./utils/id";
import { convertTrip } from "./utils/units";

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
  // The id of the trip whose summary is open.
  const [T, setT] = useState(null);
  const R = e?.distance || 0;
  const [currentSpeed, setCurrentSpeed] = useState(0);
  const [durationSeconds, setDurationSeconds] = useState(0);
  const [S, setS_1] = useState(() => (e?.trackingMode === "gps" && e.startLocation) || null);
  const [gpsAccuracy, setGpsAccuracy] = useState(null);
  const [isStationary, setIsStationary] = useState(false);
  const [isWakeLockActive, setIsWakeLockActive] = useState(false);
  const [C, setC] = useState(false);
  const [te, setTe] = useState(loadBluetoothConfig);
  const [se, setSe] = useState(() => localStorage.getItem(PASSENGER_MODE_KEY) === "true");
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
  // Marks the given trips as verified, each with the edits made in the queue.
  const onCommitTrips = (editsById) =>
    changeTrips((log) => ({
      trips: log.trips.map((trip) =>
        editsById[trip.id]
          ? { ...trip, ...editsById[trip.id], verificationStatus: "verified" }
          : trip,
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
          Un(ge || undefined);
        }, 500);
      } else if (X === "end_trip" || X === "bluetooth_end") {
        aeRef.current = true;
        window.history.replaceState({}, document.title, window.location.pathname);
        setTimeout(() => {
          Zr();
        }, 500);
      } else if (X === "verify_trips") {
        aeRef.current = true;
        window.history.replaceState({}, document.title, window.location.pathname);
        setTimeout(() => {
          setGe(true);
        }, 500);
      }
    }
    const D = () => {
      setGe(true);
    };
    const Y = (J) => {
      const X = J?.detail?.vehicleReg || a[0] || "";
      Gs(X);
    };
    window.addEventListener("open-verification-queue", D);
    window.addEventListener("open-calibration-dialog", Y);
    const Q = (J) => {
      const X = J?.detail?.vehicle;
      const ge = J?.detail?.device;
      const Se = J?.detail?.macAddress;
      Un(X, ge, Se);
    };
    const $ = () => {
      Zr();
    };
    window.addEventListener("android_bluetooth_connected", Q);
    window.addEventListener("android_bluetooth_disconnected", $);
    window.EasyLogNative = {
      isNative: true,
      onBluetoothConnected: (J, X, ge) => {
        Un(X, J, ge);
      },
      onBluetoothDisconnected: () => {
        Zr();
      },
      setPassengerMode: (J) => {
        onPassengerModeToggle(J);
      },
      isTripActive: () => !!e,
    };
    syncAndroidBridgePreferences(te, se);
    return () => {
      window.removeEventListener("open-verification-queue", D);
      window.removeEventListener("open-calibration-dialog", Y);
      window.removeEventListener("android_bluetooth_connected", Q);
      window.removeEventListener("android_bluetooth_disconnected", $);
    };
  }, [s, a, e, se, te]);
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
  const findStartAddress = async (id, latitude, longitude) => {
    const address = await reverseGeocode(latitude, longitude);
    if (address && !isPlaceholderAddress(address)) {
      setE((trip) =>
        trip?.id === id
          ? {
              ...trip,
              startLocation: { latitude, longitude, ...trip.startLocation, address },
              start: {
                ...trip.start,
                location: { latitude, longitude, ...trip.start.location, address },
              },
            }
          : trip,
      );
    }
  };
  useEffect(() => {
    if (!e || e.trackingMode !== "gps") {
      return;
    }
    if (z) {
      requestWakeLock().then(setIsWakeLockActive);
    }
    const D = new Date(e.start.timestamp).getTime();
    const Y = setInterval(() => {
      const Ee = Math.max(0, Math.floor((Date.now() - D) / 1000));
      setDurationSeconds(Ee);
    }, 1000);
    let Q = e.startLocation?.latitude || null;
    let $ = e.startLocation?.longitude || null;
    let J = Date.now();
    let trackedDistance = e.distance || 0;
    let X = null;
    if (typeof navigator !== "undefined" && "geolocation" in navigator) {
      X = navigator.geolocation.watchPosition(
        (Ee) => {
          const { latitude, longitude, accuracy, speed } = Ee.coords;
          setGpsAccuracy(accuracy);
          const _t = speed !== null && speed >= 0 ? speed * 3.6 : 0;
          const Kt = b === "mi" ? _t * 0.621371 : _t;
          setCurrentSpeed(Kt);
          setS_1((ne) => ({
            latitude,
            longitude,
            accuracy,
            timestamp: new Date().toISOString(),
            address: ne?.address || "Tracking GPS route...",
          }));
          if (!(accuracy > 100)) {
            const trip = logbook.getState().activeTrip;
            if (trip?.id !== e.id) {
              return;
            }
            const known = trip.startLocation?.address || trip.start.location?.address;
            const isUnknown = isPlaceholderAddress(known);
            if (!Q || Q === 0) {
              Q = latitude;
              $ = longitude;
              const start = {
                latitude,
                longitude,
                accuracy,
                timestamp: trip.startLocation?.timestamp || new Date().toISOString(),
                address: isUnknown ? "Resolving start address..." : known,
              };
              setE((ne) => ({
                ...ne,
                startLocation: start,
                start: { ...ne.start, location: start },
              }));
            }
            if (isUnknown) {
              const place = trip.startLocation?.latitude ? trip.startLocation : trip.start.location;
              findStartAddress(e.id, place?.latitude || latitude, place?.longitude || longitude);
            }
            if (Q !== null && $ !== null) {
              const ne = haversineDistance(Q, $, latitude, longitude, b);
              if (ne >= (b === "mi" ? 0.005 : 0.008) || _t > 3) {
                J = Date.now();
                setIsStationary(false);
                trackedDistance += ne;
                // A second window may record the same trip. It must not be counted twice.
                logbook.change(({ activeTrip, unit }) =>
                  activeTrip?.id === e.id && unit === b
                    ? {
                        activeTrip: {
                          ...activeTrip,
                          distance: Math.max(activeTrip.distance || 0, trackedDistance),
                        },
                      }
                    : {},
                );
                Q = latitude;
                $ = longitude;
              } else if (Date.now() - J > 180000) {
                setIsStationary(true);
              }
            } else {
              Q = latitude;
              $ = longitude;
            }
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
    const ge = setInterval(() => {
      if (Q && $) {
        reverseGeocode(Q, $).then((address) => {
          setS_1((Fe) => {
            if (Fe) {
              return {
                ...Fe,
                address,
              };
            }
            return null;
          });
        });
      }
    }, 35000);
    return () => {
      clearInterval(Y);
      clearInterval(ge);
      if (X !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(X);
      }
      releaseWakeLock();
      setIsWakeLockActive(false);
    };
  }, [e?.id, e?.trackingMode, z, G, b]);
  const lastKnownOdoForVehicle = (D) => Math.round(Re(D)?.end.value ?? 0) || null;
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
  const onStartGpsTrip = (D) => {
    if (D.vehicle) {
      onAddVehicle(D.vehicle);
    }
    const Y = {
      id: newId(),
      start: {
        value: D.startOdo,
        timestamp: new Date().toISOString(),
        location: D.startLocation,
      },
      distance: 0,
      status: "active",
      tripType: D.tripType,
      clientName: D.clientName,
      notes: D.notes,
      registrationNumber: D.vehicle,
      trackingMode: "gps",
      startLocation: D.startLocation,
    };
    set_(false);
    if (!startTrip(Y)) {
      return;
    }
    setDurationSeconds(0);
    setCurrentSpeed(0);
    setS_1(D.startLocation);
    if (
      isPlaceholderAddress(D.startLocation?.address) &&
      D.startLocation?.latitude &&
      D.startLocation?.longitude &&
      D.startLocation.latitude !== 0
    ) {
      findStartAddress(Y.id, D.startLocation.latitude, D.startLocation.longitude);
    }
    showNotification("GPS tracking active! Drive safely.", "success");
  };
  const onEndTrip = async () => {
    playStopTone();
    vibrate("stop");
    if (
      e?.startLocation &&
      e.startLocation.latitude &&
      e.startLocation.longitude &&
      e.startLocation.latitude !== 0
    ) {
      const $ = e.startLocation.address;
      if (isPlaceholderAddress($)) {
        await findStartAddress(e.id, e.startLocation.latitude, e.startLocation.longitude);
      }
    }
    if (S && S.latitude !== 0) {
      try {
        const $ = await reverseGeocode(S.latitude, S.longitude);
        if ($ && !isPlaceholderAddress($)) {
          setS_1((J) => {
            if (J) {
              return {
                ...J,
                address: $,
              };
            }
            return null;
          });
        }
      } catch {}
    }
    const D = loadHomeWorkConfig();
    const Y =
      S && S.latitude !== 0
        ? {
            ...S,
          }
        : undefined;
    const Q = classifyHomeWorkTrip(e?.startLocation, Y, D);
    if (Q.recommendedType) {
      setE(($) => {
        if ($?.id === e.id) {
          return {
            ...$,
            tripType: Q.recommendedType || $.tripType,
            notes: $.notes || Q.reason || undefined,
          };
        }
        return $;
      });
    }
    setT(e.id);
  };
  // Moves the running trip into the logbook. Does nothing when it has already ended.
  const finishTrip = (trip) => {
    logbook.refresh();
    if (logbook.getState().activeTrip?.id !== trip.id) {
      return false;
    }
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
    return isStored;
  };
  const onSave = (D) => {
    setT(null);
    return finishTrip({
      ...D,
      verificationStatus: D.verificationStatus || "pending",
    });
  };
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
  const Un = async (D, Y, Q) => {
    var Kt;
    if (se) {
      showNotification(
        "Passenger Mode is active. Auto-tracking skipped to prevent logging passenger travel.",
        "error",
      );
      return;
    }
    if (e) {
      showNotification("A trip is already currently active.", "success");
      return;
    }
    let $ = D;
    let J = te.defaultTripType || "work";
    let X = Y;
    if (Y || Q) {
      const ne = matchVehicleForDevice(Y, te, Q);
      if (!D && !ne.matchedMapping) {
        showNotification(`"${Y || Q}" belongs to no car, so no trip was started.`, "error");
        return;
      }
      if (ne.vehicleReg && !D) {
        $ = ne.vehicleReg;
      }
      if (ne.tripType) {
        J = ne.tripType;
      }
      if ((Kt = ne.matchedMapping) != null && Kt.deviceName) {
        X = ne.matchedMapping.deviceName;
      }
    }
    const ge = ($ || te.vehicleReg || a[0] || "MY-CAR").toUpperCase();
    onAddVehicle(ge);
    const Se = lastKnownOdoForVehicle(ge) || 0;
    const id = newId();
    let We = J;
    let Ee = {
      latitude: 0,
      longitude: 0,
      timestamp: new Date().toISOString(),
      address: "Acquiring GPS location...",
    };
    try {
      const ne = await getCurrentPosition(G);
      const st = ne.coords.latitude;
      const qe = ne.coords.longitude;
      const accuracy = ne.coords.accuracy;
      Ee = {
        latitude: st,
        longitude: qe,
        accuracy,
        timestamp: new Date().toISOString(),
        address: `${st.toFixed(4)}°, ${qe.toFixed(4)}°`,
      };
      try {
        const gt = await Promise.race([
          reverseGeocode(st, qe),
          new Promise((resolve, reject) => setTimeout(() => reject(new Error("timeout")), 1800)),
        ]);
        if (gt && !isPlaceholderAddress(gt)) {
          Ee.address = gt;
        }
      } catch {}
      const Zt = loadHomeWorkConfig();
      if (Zt.autoDetectHomeAsPersonal && isNearPlace(Ee, Zt.home)) {
        We = "personal";
      }
      reverseGeocode(st, qe)
        .then((gt) => {
          if (gt && !isPlaceholderAddress(gt)) {
            const Ae = loadHomeWorkConfig();
            const mn = {
              latitude: st,
              longitude: qe,
              accuracy,
              timestamp: new Date().toISOString(),
              address: gt,
            };
            const St = classifyHomeWorkTrip(mn, null, Ae);
            setS_1((at) => {
              if (at) {
                return {
                  ...at,
                  address: gt,
                };
              }
              return mn;
            });
            setE((at) => {
              if (at?.id !== id) {
                return at;
              }
              const jn = St.isHomeTrip && Ae.autoDetectHomeAsPersonal ? "personal" : at.tripType;
              return {
                ...at,
                tripType: jn,
                startLocation: {
                  ...(at.startLocation || Ee),
                  latitude: st,
                  longitude: qe,
                  address: gt,
                },
                start: {
                  ...at.start,
                  location: {
                    ...(at.start?.location || Ee),
                    latitude: st,
                    longitude: qe,
                    address: gt,
                  },
                },
              };
            });
          }
        })
        .catch((gt) => {
          console.warn("Background reverse geocode failed on auto-start:", gt);
        });
    } catch (error) {
      console.warn("Could not get initial GPS location for Bluetooth trip", error);
    }
    const Fe = {
      id,
      start: {
        value: Se,
        timestamp: new Date().toISOString(),
        location: Ee,
      },
      distance: 0,
      status: "active",
      tripType: We,
      registrationNumber: ge,
      trackingMode: "gps",
      triggerSource: "bluetooth",
      startLocation: Ee,
    };
    if (!startTrip(Fe)) {
      return;
    }
    setDurationSeconds(0);
    setCurrentSpeed(0);
    setS_1(Ee);
    playStartTone();
    vibrate("start");
    const Pe = loadHomeWorkConfig();
    const tt = Pe.autoDetectHomeAsPersonal && isNearPlace(Ee, Pe.home);
    const Ne = X ? ` (${X})` : "";
    const _t = tt
      ? `🚗 Connected to Car${Ne}! Auto-tracking started for ${ge} (Home: Personal Commute)`
      : `🚗 Connected to Car${Ne}! Auto-tracking started for ${ge}`;
    showNotification(_t, "success");
  };
  const Zr = async () => {
    if (!e) {
      showNotification("No active trip to end.", "error");
      return;
    }
    if (e.trackingMode === "gps") {
      if (te.autoEndTrip) {
        const D = Math.round(R * 10) / 10;
        const Y = e.start.value + Math.round(D);
        let Q = S?.address;
        if ((!Q || isPlaceholderAddress(Q)) && S && S.latitude !== 0) {
          try {
            Q = await reverseGeocode(S.latitude, S.longitude);
          } catch {}
        }
        let $ = e.startLocation || e.start.location;
        let J = $?.address;
        if ((!J || isPlaceholderAddress(J)) && $ && $.latitude && $.longitude && $.latitude !== 0) {
          try {
            const Ne = await reverseGeocode($.latitude, $.longitude);
            if (Ne && !isPlaceholderAddress(Ne)) {
              J = Ne;
            }
          } catch (error) {
            console.warn("Could not reverse geocode start location on auto trip end", error);
          }
        }
        if ($ && J) {
          $ = {
            ...$,
            address: J,
          };
        }
        const X = S
          ? {
              ...S,
              address: Q,
            }
          : undefined;
        const ge = loadHomeWorkConfig();
        const Se = classifyHomeWorkTrip($, X, ge);
        let We = e.tripType || "work";
        let Ee = e.notes;
        if (Se.recommendedType) {
          We = Se.recommendedType;
          if (!Ee && Se.reason) {
            Ee = Se.reason;
          }
        }
        const Fe = {
          ...e,
          status: "completed",
          distance: D,
          tripType: We,
          notes: Ee,
          start: {
            ...e.start,
            location: $,
          },
          startLocation: $,
          end: {
            value: Y,
            timestamp: new Date().toISOString(),
            location: X,
          },
          endLocation: X,
        };
        if (!onSave(Fe)) {
          return;
        }
        playStopTone();
        vibrate("stop");
        const Pe =
          Se.isHomeTrip && ge.autoDetectHomeAsPersonal
            ? `🚗 Car Disconnected — Saved as Personal (Home Commute, ${D} ${b})`
            : `🚗 Car Disconnected — Trip saved (${D} ${b})`;
        showNotification(Pe, "success");
        const tt = Fe.registrationNumber || te.vehicleReg || a[0];
        if (tt) {
          const Ne = getCalibrationStatus(tt, s);
          if (Ne.isOverdue) {
            setTimeout(() => {
              notifyCalibrationDue(tt, Ne.daysSinceLastCalibration);
              showNotification(
                `⚠️ ${tt} is due for monthly odometer calibration (${Ne.daysSinceLastCalibration} days since last sync)`,
                "error",
              );
            }, 1200);
          }
        }
      } else {
        onEndTrip();
        showNotification("🚗 Car Disconnected — Review and save your trip", "success");
        const D = e.registrationNumber || te.vehicleReg || a[0];
        if (D) {
          const Y = getCalibrationStatus(D, s);
          if (Y.isOverdue) {
            setTimeout(() => {
              notifyCalibrationDue(D, Y.daysSinceLastCalibration);
            }, 1200);
          }
        }
      }
    } else {
      ot();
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
      activeTrip: tagged(log.activeTrip),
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
    }));
    // The Bluetooth device, the calibration and the filter of the list belong to the car too.
    const config = renameVehicleInConfig(te, Q, $);
    if (config !== te) {
      onSaveBluetoothConfig(config);
    }
    renameCalibration(Q, $);
    setDt((vehicle) => (vehicle === Q ? $ : vehicle));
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
  const Re = (D) => {
    const Y = s.filter((Q) => Q.registrationNumber === D && Q.status === "completed" && Q.end);
    if (Y.length === 0) {
      return null;
    }
    return Y.sort((Q, $) => {
      const J = new Date(Q.end.timestamp).getTime();
      return new Date($.end.timestamp).getTime() - J;
    })[0];
  };
  const bt = (D, Y, Q, clientName_1, J, X) => {
    if (X) {
      onAddVehicle(X);
    }
    if (m === "start") {
      if (X) {
        const ge = Re(X);
        // The reading as the user sees it: a converted one has decimals.
        const lastOdo = Math.round(ge?.end?.value ?? 0);
        if (ge && ge.end && D > lastOdo) {
          const gap = D - lastOdo;
          if (gap > 0) {
            setHn({
              value: D,
              imageUrl: Y,
              notes: Q,
              clientName: clientName_1,
              tripType: J,
              registrationNumber: X,
            });
            setEn({
              gap,
              lastOdo,
              currentOdo: D,
              vehicle: X,
              lastTime: ge.end.timestamp,
            });
            setU(false);
            setHi(true);
            return;
          }
        }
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
    if (!En || !hn) {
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
        timestamp: new Date().toISOString(),
        imageUrl: hn.imageUrl,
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
    logbook.change(() => ({ trips: [], activeTrip: null, snapshots: [] }), { snapshot: "none" });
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
    if (count === 0) {
      logbook.change(() => ({ unit }));
      return;
    }
    const [from, to] = unit === "mi" ? ["kilometers", "miles"] : ["miles", "kilometers"];
    const convert = () => {
      const isStored = changeTrips(
        (log) => ({
          unit,
          trips: log.trips.map((trip) => convertTrip(trip, log.unit, unit)),
          activeTrip: convertTrip(log.activeTrip, log.unit, unit),
        }),
        { snapshot: "before" },
      );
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
            className="bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 rounded-2xl p-4 text-white shadow-md shadow-amber-500/20 border border-amber-400/30 flex items-start justify-between gap-3 cursor-pointer hover:shadow-lg transition-all transform hover:-translate-y-0.5 group animate-fade-in"
          >
            <div className="flex items-start space-x-3">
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
              className="px-3 py-2 bg-white hover:bg-amber-50 text-amber-900 font-bold text-xs rounded-xl shadow-xs transition shrink-0 flex items-center space-x-1 whitespace-nowrap active:scale-95 self-center"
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
      {e && T === e.id && (
        <TripSummaryModal
          isOpen
          trip={e}
          trackedDistance={R}
          durationSeconds={durationSeconds}
          endLocation={S}
          distanceUnit={b}
          allTrips={s}
          onSave={onSave}
          onCancel={() => setT(null)}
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
        onSimulateConnect={() => Un()}
        onSimulateDisconnect={() => Zr()}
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
          onSimulateConnect={(D, Y, Q) => Un(D, Y, Q)}
          onSimulateDisconnect={() => Zr()}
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
          onCommitTrips={onCommitTrips}
          onDeleteTrip={qr}
          onViewMap={onViewMap}
          onOpenFullEditor={(D) => {
            setGe(false);
            onEdit(D);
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
