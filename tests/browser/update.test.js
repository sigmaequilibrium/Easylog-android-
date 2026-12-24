import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import express from "express";
import { openApp, port, root } from "./app.js";

const dist = path.join(root, "dist");
const read = (file) => readFileSync(path.join(dist, file), "utf8");

// Serves the built app. After publish() it serves a second version with another title. Its files
// take a second to arrive, so that installing it takes a while. fail(file) answers with an error.
const serveApp = async (t) => {
  const pageOf2 = read("index.html").replace("</title>", " (version 2)</title>");
  const workerOf2 = read("sw.js").replace(/(url:"index\.html",revision:")\w+/, "$1version2");
  assert.notEqual(workerOf2, read("sw.js"), "the second version has no service worker of its own");
  let published = false;
  const failing = new Set();
  const app = express();
  app.use((request, response, next) => {
    if (failing.has(request.path)) return response.sendStatus(503);
    if (!published) return next();
    if (request.path === "/sw.js") return response.type("js").send(workerOf2);
    if (request.path === "/index.html" || request.path === "/") {
      return setTimeout(() => response.type("html").send(pageOf2), 1000);
    }
    next();
  });
  app.use(express.static(dist));
  const server = await new Promise((resolve) => {
    const listening = app.listen(port + 1, "127.0.0.1", () => resolve(listening));
  });
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return {
    url: `http://127.0.0.1:${port + 1}/`,
    publish: () => (published = true),
    fail: (file) => failing.add(file),
  };
};

// Opens the app a second time, as the installed version that needs no server.
const openInstalled = async (page) => {
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller);
};
const checkForUpdates = async (page) => {
  await page.getByRole("button", { name: /v2\.0\.0/ }).click();
  await page.getByRole("button", { name: /Check for Updates Now/ }).click();
  const answer = page.getByText(
    /New update ready!|on the latest version!|check for updates did not finish/,
  );
  await answer.waitFor();
  return answer.innerText();
};

test("a new version is found and one tap puts it in place", async (t) => {
  const { url, publish } = await serveApp(t);
  await openApp({ url, serviceWorkers: "allow" }, async (page) => {
    await openInstalled(page);
    publish();
    assert.equal(await checkForUpdates(page), "New update ready!");

    let loads = 0;
    page.on("load", () => (loads += 1));
    await page.getByRole("button", { name: "Reload to Apply" }).click();
    await page.waitForFunction(() => document.title.includes("version 2"));
    await page.waitForTimeout(2000);
    assert.equal(loads, 1, "the page was loaded more than once");
    const waiting = await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      return Boolean(registration.waiting);
    });
    assert.equal(waiting, false, "the new version is still waiting");
  });
});

test("the app says that it is up to date when there is no new version", async (t) => {
  const { url } = await serveApp(t);
  await openApp({ url, serviceWorkers: "allow" }, async (page) => {
    await openInstalled(page);
    assert.match(await checkForUpdates(page), /^You're on the latest version!/);
  });
});

for (const [problem, file] of [
  ["the server sends an error", "/sw.js"],
  ["the new version cannot be loaded", "/index.html"],
]) {
  test(`the app does not say that it is up to date when ${problem}`, async (t) => {
    const { url, publish, fail } = await serveApp(t);
    await openApp({ url, serviceWorkers: "allow" }, async (page) => {
      await openInstalled(page);
      publish();
      fail(file);
      assert.match(await checkForUpdates(page), /^The check for updates did not finish/);
    });
  });
}
