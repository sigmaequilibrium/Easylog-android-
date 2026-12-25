# EasyLogAuto (source rebuilt from APK v1.8.5)

Smart mileage & ATO logbook tracker — GPS drive tracking, car Bluetooth auto-start,
AI trip tagging, route maps and odometer photo scanning.

This project was **recovered from `EasyLogAuto-1.8.5-debug.apk`**. The APK only
contained the compiled web app, so the code here was decompiled from that build
and reorganised into a normal React project. At that time it was checked against the
original: every screen tested rendered the same content and looked pixel-identical.
Defects found later are fixed here, so some screens now differ.

## Running it

```bash
npm install
npm run dev          # app + API on http://localhost:3000
```

For production: `npm run build && npm start`.

Set `GEMINI_API_KEY` to enable odometer photo scanning and AI trip tagging: copy
`.env.example` to `.env` and put your key in it. The server reads `.env` when it
starts. This needs Node 20.12 or newer. In Google AI Studio the key is set for you
as a server-side secret.

`PORT` picks another port. Other devices on your network can open the app too, such
as your phone. A browser allows GPS, the live camera and the backup folder there only
over `https`. `BIND_ADDRESS=127.0.0.1` keeps the app to this computer.

## Tests

```bash
npm run test:unit                 # the parts that need no browser
npx playwright install chromium   # once: the browser for the next command
npm run test:browser              # builds the app and uses it like a driver does
```

`npm test` runs both. The tests never call an outside service: they bring the answers
themselves. They use the ports 3210 and 3211, `TEST_PORT` picks others.

## Project layout

```
server.js                  Express server: runs the app and the /api endpoints
index.html                 Page shell (fonts, meta tags)
src/main.jsx               Entry point
src/App.jsx                Main app: state, tracking logic, layout
src/components/            Screens and modals (TripList, TripEditor, RouteMapModal,
                           OdometerScanner, BluetoothSetupModal, SettingsModal, ...)
src/services/              The logbook, live trips and their distance, backups, Bluetooth,
                           geocoding, notifications, calibration, permissions, odometer AI,
                           trip prediction
src/utils/, src/constants/ Small helpers and localStorage keys
public/                    Icons, PWA manifest and what a tap on an alert does
capacitor.config.json      For rebuilding the Android app (webDir: dist)
tests/trip.js              Example trips for the tests
tests/drive.js             Simulated drives for the tests, with the errors of real GPS
tests/drives.txt           Drives that EasyLog has to count the same
tests/unit/                Tests of single functions and of the server
tests/browser/             Tests of the app in Chromium (app.js: shared steps, phone.js:
                           stand-ins for GPS, car Bluetooth and alerts)
```

Trips, cars, their last odometer readings, the unit and the snapshots are stored in
the browser. Only `src/services/logbook.js` reads and writes them. To change something,
call `logbook.change(...)`: it starts from what is stored at that moment. So two open
windows, or a late answer from the network, never undo each other's changes.

`src/services/driveDistance.js` counts the distance of a GPS trip, one position after
another. The speed that the phone reports says how far the car goes, and the places
check it. Positions that jump, the noise of a parked phone and a walk around the car do
not count. Its tests drive at several speeds, with stops, gaps and reloads, and allow an
error of 2 percent, or up to 4 percent on winding roads and with rough positions.

The app EasyLog counts by the same rule. `tests/drives.txt` holds drives that both have
to count the same. So bring a change of the rule to the other repository, too.

What a trip does when it stops, goes on or gets saved is in `src/services/liveTrip.js`.

Stack: React 18.3, Vite 6, Tailwind CSS 3.4, Leaflet 1.9.4, lucide-react 0.555.

`overrides` in `package.json` gives the build tool `workbox-build` a newer `glob`,
because the version it asks for has known weaknesses. Remove the entry when
`workbox-build` asks for version 14 or newer itself.

## What's original and what's rebuilt

- **Front end (`src/`)** — the original app logic, decompiled. Component, file and
  top-level function names were chosen during the rebuild (the build had stripped
  them). Local variable names inside functions are still short (`e`, `t`, `s`…);
  renaming them is a good first job for AI Studio.
- **`server.js`** — new. The APK didn't include the original server, so its four
  endpoints were recreated from what the app sends and expects:
  `/api/analyze-odometer`, `/api/predict-trip-tag`, `/api/geocode`,
  `/api/reverse-geocode`. The odometer prompt is the app's own; the trip-tagging
  prompt was written fresh. If the endpoint for trip tags or addresses fails, the
  app falls back to its built-in rules and public map services. Without the odometer
  endpoint the reading has to be typed.
- **Styles** — Tailwind is set up as a real build again (the APK only had the
  compiled CSS), so new Tailwind classes work.
- **Not included** — the Android-only native code (e.g. the `window.AndroidBridge`
  Bluetooth hooks). The web app doesn't need it.

## Bringing it into Google AI Studio

AI Studio's Build mode imports existing projects from GitHub: push this folder to
a GitHub repo, then in Build choose **+ → Import from GitHub**. Once imported,
check that `GEMINI_API_KEY` appears under Secrets.
