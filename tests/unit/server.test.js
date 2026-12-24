// Runs a copy of server.js in a folder of its own, so that your .env and dist stay out of it.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const port = Number(process.env.TEST_PORT) || 3210;
const { scripts } = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));

let folder;
before(() => {
  folder = mkdtempSync(path.join(os.tmpdir(), "easylog-server-"));
  copyFileSync(path.join(root, "server.js"), path.join(folder, "server.js"));
  copyFileSync(path.join(root, "package.json"), path.join(folder, "package.json"));
  symlinkSync(path.join(root, "node_modules"), path.join(folder, "node_modules"), "junction");
  mkdirSync(path.join(folder, "dist"));
  writeFileSync(path.join(folder, "dist", "index.html"), "<p>The built app</p>");
  writeFileSync(path.join(folder, ".env"), `GEMINI_API_KEY=key-from-the-env-file\nPORT=${port}\n`);
});
after(() => rmSync(folder, { recursive: true, force: true }));

// Runs "npm start" without npm and gives the line that the server prints when it is ready.
const start = async (t, variables = {}) => {
  const { GEMINI_API_KEY, PORT, NODE_ENV, ...inherited } = process.env;
  const [program, ...args] = scripts.start.split(" ");
  assert.equal(program, "node");
  const server = spawn(process.execPath, args, {
    cwd: folder,
    env: { ...inherited, BIND_ADDRESS: "127.0.0.1", ...variables },
  });
  const closed = new Promise((resolve) => server.once("close", resolve));
  t.after(async () => {
    server.kill();
    await closed;
  });
  let errors = "";
  server.stderr.on("data", (text) => (errors += text));
  return new Promise((resolve, reject) => {
    server.stdout.once("data", (text) => resolve(String(text)));
    closed.then((code) => reject(new Error(`The server stopped with code ${code}. ${errors}`)));
  });
};

test("npm start serves the built app with the settings in .env", async (t) => {
  const line = await start(t);
  assert.match(line, new RegExp(`localhost:${port}\\b`));
  assert.doesNotMatch(line, /GEMINI_API_KEY not set/);
  const page = await fetch(`http://127.0.0.1:${port}/`);
  assert.equal(await page.text(), "<p>The built app</p>");
});

test("a variable that is already set wins over .env", async (t) => {
  assert.match(await start(t, { GEMINI_API_KEY: "" }), /GEMINI_API_KEY not set/);
});

test("the server does not say that it is running when its port is in use", async (t) => {
  await start(t);
  await assert.rejects(start(t), /stopped with code 1.*EADDRINUSE/s);
});

test("a place without a street gets the short name of its state", async (t) => {
  // Stands in for the map service, so that the test asks nobody outside.
  const answer = (state) => JSON.stringify({ address: { town: "Hornsby", state } });
  const states = JSON.stringify([answer("New South Wales"), answer("Bavaria"), "{}"]);
  const mock = `const answers = ${states}; globalThis.fetch = async () => new Response(answers.shift())`;
  await start(t, { NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent(mock)}` });
  const lookUp = async () =>
    (await fetch(`http://127.0.0.1:${port}/api/reverse-geocode?lat=-33.7&lon=151.1`)).json();
  assert.deepEqual(await lookUp(), { address: "Hornsby, NSW" });
  assert.deepEqual(await lookUp(), { address: "Hornsby, Bavaria" });
  assert.deepEqual(await lookUp(), { error: "No address found" });
});

test("no npm script sets a variable in front of a command, which fails on Windows", () => {
  for (const [name, command] of Object.entries(scripts)) {
    assert.doesNotMatch(command, /(^|&&?|\|\|?)\s*\w+=/, `npm run ${name}`);
  }
});
