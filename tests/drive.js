// Simulated drives: where a car is every second, and what a phone in it reports.
import { readFileSync } from "node:fs";

const TICKS = 20; // per second
const ACCELERATION = 1.5; // metres per second, every second
const BRAKING = 2;
const CORNER = { speed: 20 / 3.6, radius: 8 };

const METRES_PER_DEGREE = (6371000 * Math.PI) / 180;
const START = { latitude: -33.8688, longitude: 151.2093 };

/** The coordinates of a point, in metres north and east of the start of every drive. */
export const placeAt = (north, east, { latitude, longitude } = START) => ({
  latitude: latitude + north / METRES_PER_DEGREE,
  longitude: longitude + east / METRES_PER_DEGREE / Math.cos((latitude * Math.PI) / 180),
});

/**
 * Drives the legs one after another and gives { north, east, speed, driven } for every second.
 *
 * { metres, kmh, turn }  drives so far, and then turns by so many degrees at 20 km/h
 * { wait }               stands still for so many seconds
 */
export const drive = (legs) => {
  const car = { north: 0, east: 0, speed: 0, driven: 0 };
  const seconds = [{ ...car }];
  let heading = 0;
  let ticks = 0;
  const move = (speed, turned = 0) => {
    const metres = speed / TICKS;
    heading += turned;
    car.speed = speed;
    car.north += Math.cos(heading) * metres;
    car.east += Math.sin(heading) * metres;
    car.driven += metres;
    ticks += 1;
    if (ticks % TICKS === 0) seconds.push({ ...car });
    return metres;
  };
  legs.forEach(({ metres = 0, kmh = 0, turn = 0, wait = 0 }, i) => {
    for (let tick = 0; tick < wait * TICKS; tick++) move(0);
    const next = turn ? CORNER.speed : (legs[i + 1]?.kmh ?? 0) / 3.6;
    const top = kmh / 3.6;
    for (let left = metres; left > 0.05;) {
      const canStillBrake = Math.sqrt(Math.min(next, top) ** 2 + 2 * BRAKING * left);
      left -= move(Math.max(0.5, Math.min(car.speed + ACCELERATION / TICKS, top, canStillBrake)));
    }
    const angle = (turn * Math.PI) / 180;
    const parts = Math.ceil((Math.abs(angle) * CORNER.radius * TICKS) / CORNER.speed);
    for (let part = 0; part < parts; part++) move(CORNER.speed, angle / parts);
  });
  return [...seconds, { ...car }];
};

export const repeat = (times, ...legs) => Array.from({ length: times }, () => legs).flat();

// Always the same sequence of numbers between 0 and 1 for a seed.
const randomNumbers = (seed) => {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
};

/**
 * What a phone reports during a drive, one position a second.
 *
 * drift     how far off the positions are, in metres. As in a real receiver this error is about
 *           the same from one second to the next, and another one a minute later.
 * jitter    what comes on top of it and is new every second, in metres
 * accuracy  what the phone says about them, in metres
 * speed     what it says about its speed: gets the true one in metres per second
 * from      when the drive begins, in milliseconds
 */
export const positions = (
  seconds,
  { drift = 0, jitter = 0, accuracy = 5, speed = (known) => known, from = 0, seed = 1 } = {},
) => {
  const random = randomNumbers(seed);
  const gauss = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const kept = Math.exp(-1 / 60);
  const added = drift * Math.sqrt(1 - kept ** 2);
  const off = { north: drift * gauss(), east: drift * gauss() };
  return seconds.map((car, second) => {
    off.north = off.north * kept + added * gauss();
    off.east = off.east * kept + added * gauss();
    return {
      ...placeAt(car.north + off.north + jitter * gauss(), car.east + off.east + jitter * gauss()),
      accuracy,
      speed: speed(car.speed && Math.max(0, car.speed + 0.2 * gauss())),
      time: from + second * 1000,
    };
  });
};

/**
 * The drives of drives.txt, which explains itself: { name, really, counted, reports } in metres. A
 * report is a position of the phone or "restart".
 */
export const sharedDrives = () => {
  const start = { latitude: -33.8, longitude: 151 };
  const from = Date.parse("2026-12-24T10:00:00+11:00");
  const drives = [];
  for (const line of readFileSync(new URL("./drives.txt", import.meta.url), "utf8").split("\n")) {
    const [, name, really, counted] =
      /^drive (.+) \| really (\d+) \| counted ([\d.]+)$/.exec(line) ?? [];
    if (name) drives.push({ name, really: +really, counted: +counted, reports: [] });
    else if (line === "restart") drives.at(-1).reports.push(line);
    else if (line && !line.startsWith("#")) {
      const [second, east, north, accuracy, speed] = line.split(" ").map(Number);
      const place = placeAt(north, east, start);
      drives.at(-1).reports.push({ ...place, accuracy, speed, time: from + second * 1000 });
    }
  }
  return drives;
};
