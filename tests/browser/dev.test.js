// "npm run dev" runs every effect of the app twice when it opens.
import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { createServer } from "vite";
import { addTrip, openApp, port, root, stored, trip } from "./app.js";

test("the development version leaves the stored logbook alone", async (t) => {
  const server = await createServer({
    root,
    configFile: path.join(root, "vite.config.js"),
    logLevel: "error",
    server: { host: "127.0.0.1", port: port + 1, strictPort: true },
  });
  t.after(() => server.close());
  await server.listen();
  const storage = {
    easylog_trips: [trip({ id: "a" }), trip({ id: "b" })],
    easylog_vehicles: ["CAR-1"],
    easylog_backups: [
      { id: "s1", timestamp: "2026-02-09T00:00:00Z", tripCount: 1, sizeBytes: 9, data: [trip()] },
    ],
    easylog_tracking_mode: "camera",
    easylog_wake_lock: "false",
  };
  await openApp({ storage, url: `http://127.0.0.1:${port + 1}/` }, async (page) => {
    await page.waitForTimeout(500);
    for (const [key, value] of Object.entries(storage)) {
      const expected = value === "false" ? false : JSON.parse(JSON.stringify(value));
      assert.deepEqual(await stored(page, key), expected, key);
    }
    await page.getByRole("button", { name: /Start New Trip/ }).waitFor();
    await addTrip(page, { from: 20000, to: 20040, notes: "A new one" });
    await page.reload();
    await page.getByText("A new one").waitFor();
    const ids = (await stored(page, "easylog_trips")).map(({ id }) => id);
    assert.deepEqual(ids.slice(1), ["a", "b"]);
  });
});
