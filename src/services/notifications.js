import { formatDistance } from "../utils/format.js";
import { isUnresolved } from "./addressRepair.js";

const PUSH_ENABLED_KEY = "easylog_push_enabled";

const PUSH_PREFERENCES_KEY = "easylog_push_preferences";

const DEFAULT_PUSH_PREFERENCES = {
  enabled: true,
  notifyTripStarted: true,
  notifyTripEnded: true,
  notifyAwaitingVerification: true,
  notifyCalibrationDue: true,
};

const isNotificationSupported = () => typeof window !== "undefined" && "Notification" in window;

export const loadPushPreferences = () => {
  if (typeof window === "undefined") {
    return DEFAULT_PUSH_PREFERENCES;
  }
  try {
    const e = localStorage.getItem(PUSH_PREFERENCES_KEY);
    const t = localStorage.getItem(PUSH_ENABLED_KEY);
    let s = e
      ? JSON.parse(e)
      : {
          ...DEFAULT_PUSH_PREFERENCES,
        };
    if (t !== null && !e) {
      s.enabled = t !== "false";
    }
    return {
      enabled: s.enabled ?? true,
      notifyTripStarted: s.notifyTripStarted ?? true,
      notifyTripEnded: s.notifyTripEnded ?? true,
      notifyAwaitingVerification: s.notifyAwaitingVerification ?? true,
      notifyCalibrationDue: s.notifyCalibrationDue ?? true,
    };
  } catch (error) {
    console.warn("Failed to parse stored notification preferences", error);
    return DEFAULT_PUSH_PREFERENCES;
  }
};

export const savePushPreferences = (e) => {
  const s = {
    ...loadPushPreferences(),
    ...e,
  };
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(PUSH_PREFERENCES_KEY, JSON.stringify(s));
      localStorage.setItem(PUSH_ENABLED_KEY, s.enabled ? "true" : "false");
    } catch (error) {
      console.warn("Failed to persist notification preferences", error);
    }
  }
  return s;
};

export const getPushStatus = () => {
  const preferences = loadPushPreferences();
  if (!isNotificationSupported()) {
    return {
      supported: false,
      permission: "unsupported",
      enabled: false,
      preferences,
    };
  }
  const Notification_permission = Notification.permission;
  const enabled = Notification_permission === "granted" && preferences.enabled;
  return {
    supported: true,
    permission: Notification_permission,
    enabled,
    preferences,
  };
};

export const requestPushPermission = async () => {
  if (!isNotificationSupported()) {
    return false;
  }
  try {
    if ((await Notification.requestPermission()) === "granted") {
      return (
        savePushPreferences({
          enabled: true,
        }),
        true
      );
    }
    return (
      savePushPreferences({
        enabled: false,
      }),
      false
    );
  } catch (error) {
    console.error("Error requesting notification permission:", error);
    return false;
  }
};

/**
 * Opens what an alert is about. Its data says what that is. The service worker sends the same data
 * when the driver taps an alert, see public/notification-click.js.
 */
export const openFromAlert = ({ action, vehicleReg, tripId } = {}) => {
  window.focus();
  if (action === "open_verification") {
    window.dispatchEvent(new CustomEvent("open-verification-queue", { detail: { tripId } }));
  } else if (action === "open_calibration") {
    window.dispatchEvent(new CustomEvent("open-calibration-dialog", { detail: { vehicleReg } }));
  }
};

// The service worker shows the alerts, as Android asks for. A page without one, as in the Android
// build, has nothing to wait for.
const findWorker = async () => {
  if (!(await navigator.serviceWorker?.getRegistration())) {
    return null;
  }
  const tooLate = new Promise((resolve) => setTimeout(() => resolve(null), 3000));
  return Promise.race([navigator.serviceWorker.ready, tooLate]);
};

async function showPushNotification(e, options) {
  const o = getPushStatus();
  if (!o.supported || !o.enabled || o.permission !== "granted") {
    return false;
  }
  const t = {
    icon: "/pwa-192x192.png",
    badge: "/apple-touch-icon.png",
    renotify: true,
    ...options,
  };
  try {
    try {
      const d = await findWorker();
      if (d) {
        await d.showNotification(e, t);
        return true;
      }
    } catch (error) {
      console.warn("Service worker showNotification failed, using fallback:", error);
    }
    const a = new Notification(e, t);
    a.onclick = (d) => {
      d.preventDefault();
      openFromAlert(t.data);
      a.close();
    };
    return true;
  } catch (error) {
    console.error("Error displaying notification:", error);
    return false;
  }
}

/** The car is on its way: a GPS trip has started, by hand or by Bluetooth. It can lack a plate. */
export const notifyTripStarted = async ({ registrationNumber }) => {
  if (!loadPushPreferences().notifyTripStarted) {
    return false;
  }
  const title = registrationNumber ? `Trip started: ${registrationNumber}` : "Trip started";
  return showPushNotification(title, {
    body: "GPS tracking is on. Drive safely.",
    tag: "easylog-trip-started",
  });
};

const drivenMinutes = ({ start, end }) =>
  Math.max(1, Math.round((Date.parse(end.timestamp) - Date.parse(start.timestamp)) / 60000));

/** A trip has ended. isSaved is false while the driver still has to save it. */
export const notifyTripEnded = async (trip, unit, { isSaved = true } = {}) => {
  if (!loadPushPreferences().notifyTripEnded) {
    return false;
  }
  const address = trip.endLocation?.address;
  const facts = [
    trip.registrationNumber,
    `${drivenMinutes(trip)} min`,
    isUnresolved(address) ? "" : `to ${address}`,
  ].filter(Boolean);
  return showPushNotification(`Trip ended: ${formatDistance(trip.distance)} ${unit}`, {
    body: `${facts.join(", ")}.${isSaved ? "" : " Open the app to review and save it."}`,
    tag: "easylog-trip-ended",
    data: isSaved ? { action: "open_verification", tripId: trip.id } : {},
  });
};

/** A saved trip waits for the driver. count tells how many do. */
export const notifyVerificationNeeded = async (trip, unit, count) => {
  if (!loadPushPreferences().notifyAwaitingVerification) {
    return false;
  }
  const car = trip.registrationNumber ? ` (${trip.registrationNumber})` : "";
  const others = count > 1 ? ` ${count} trips are waiting.` : "";
  return showPushNotification("Trip saved: needs verification", {
    body: `${formatDistance(trip.distance)} ${unit}${car}. Tap to review Work vs Personal and add a reason.${others}`,
    tag: "easylog-trip-verification",
    data: { action: "open_verification", tripId: trip.id },
  });
};

export const notifyCalibrationDue = async (e, daysSinceLastCalibration) => {
  if (!loadPushPreferences().notifyCalibrationDue) {
    return false;
  }
  const o =
    daysSinceLastCalibration && daysSinceLastCalibration > 30
      ? ` (${daysSinceLastCalibration} days since last sync)`
      : "";
  return showPushNotification("⚠️ ATO Odometer Calibration Due", {
    body: `${e.toUpperCase()}: Monthly calibration required to maintain compliant logbook records. Tap to verify dashboard odometer.${o}`,
    tag: `easylog-calibration-${e.toLowerCase()}`,
    data: { action: "open_calibration", vehicleReg: e },
  });
};

export const sendTestNotification = async (e, t = "km") => {
  if (e === "started") {
    return showPushNotification("🚗 Test: Trip Started", {
      body: "GPS drive tracking is active for Toyota Hilux. Safe driving!",
      tag: "easylog-test-started",
    });
  }
  if (e === "ended") {
    return showPushNotification(`🛑 Test: Trip Ended (28.4 ${t})`, {
      body: "Drive finished and saved. Destination: 100 George St, Sydney CBD.",
      tag: "easylog-test-ended",
      data: { action: "open_verification" },
    });
  }
  if (e === "calibration") {
    return showPushNotification("⚠️ Test: ATO Calibration Reminder", {
      body: "TEST-CAR: Monthly odometer calibration is due. Tap to align physical dashboard with logbook.",
      tag: "easylog-test-calibration",
      // Without a car the dialog opens with the first one of the user.
      data: { action: "open_calibration" },
    });
  }
  return showPushNotification("🚗 Test: Trip Logged (Needs Verification)", {
    body: `15.0 ${t} (TEST-CAR) completed. Tap to review Work vs Personal and add reason.`,
    tag: "easylog-test-verification",
    data: { action: "open_verification" },
  });
};
