// Part of the service worker: what happens when the driver taps an alert. An app that is open
// comes to the front and gets the data of the alert, see openFromAlert in
// src/services/notifications.js. Otherwise the app opens with a link that does the same.
const linkFor = ({ action, vehicleReg = "" }) => {
  if (action === "open_verification") return "/?action=verify_trips";
  if (action === "open_calibration") {
    return `/?action=calibrate&vehicle=${encodeURIComponent(vehicleReg)}`;
  }
  return "/";
};

const openApp = async (data) => {
  const [app] = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  if (!app) return self.clients.openWindow(linkFor(data));
  app.postMessage({ type: "alert-tapped", data });
  return app.focus();
};

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(openApp(event.notification.data ?? {}));
});
