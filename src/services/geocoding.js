export async function searchAddresses(e) {
  const t = e.trim();
  if (!t || t.length < 3) {
    return [];
  }
  try {
    const s = new AbortController();
    const o = setTimeout(() => s.abort(), 4000);
    const a = await fetch(`/api/geocode?q=${encodeURIComponent(t)}`, {
      signal: s.signal,
    });
    clearTimeout(o);
    if (a.ok) {
      const d = await a.json();
      if (Array.isArray(d.results) && d.results.length > 0) {
        return d.results;
      }
    }
  } catch {}
  try {
    const s = new AbortController();
    const o = setTimeout(() => s.abort(), 4500);
    const a = await fetch(
      `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(t)}&limit=5&addressdetails=1`,
      {
        signal: s.signal,
        headers: {
          Accept: "application/json",
        },
      },
    );
    clearTimeout(o);
    if (a.ok) {
      const d = await a.json();
      if (Array.isArray(d)) {
        return d.map((u) => ({
          displayName: u.display_name.split(",").slice(0, 3).join(",").trim(),
          fullAddress: u.display_name,
          lat: parseFloat(u.lat),
          lon: parseFloat(u.lon),
        }));
      }
    }
  } catch (error) {
    console.warn("Direct geocoding fallback failed", error);
  }
  return [];
}

const reverseGeocodeCache = new Map();

// When the lookup of a place failed. It is tried again after a minute.
const failedLookups = new Map();

const RETRY_AFTER = 60000;

export const forgetFailedLookups = () => failedLookups.clear();

// What stands in for an address when no service answers: "-33.8688°, 151.2093°".
export const isCoordinates = (address) => /^-?[\d.]+°, -?[\d.]+°$/.test(address.trim());

export function isPlaceholderAddress(e) {
  if (!e || !e.trim()) {
    return true;
  }
  const t = e.toLowerCase();
  return (
    t.includes("locating") ||
    t.includes("getting gps") ||
    t.includes("acquiring") ||
    t.includes("resolving") ||
    t.includes("pending") ||
    t.includes("tracking gps") ||
    t === "current location" ||
    t === "start location"
  );
}

/** Stands in for an address that is not known yet. */
export const coordinateText = (latitude, longitude) =>
  `${latitude.toFixed(4)}°, ${longitude.toFixed(4)}°`;

const SHORT_STATES = {
  "new south wales": "NSW",
  victoria: "VIC",
  queensland: "QLD",
  "western australia": "WA",
  "south australia": "SA",
  tasmania: "TAS",
  "australian capital territory": "ACT",
  "northern territory": "NT",
};

// The short name of an Australian state. All others keep their name.
const shortState = (name) => SHORT_STATES[name?.trim().toLowerCase()] ?? name ?? "";

// What an address service answers, or null when it fails or takes too long.
const ask = async (url, timeout, options) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

// Asks one service after another. Gives null when none of them knows an address.
const askServices = async (e, t) => {
  const own = await ask(`/api/reverse-geocode?lat=${e}&lon=${t}`, 4000);
  if (own?.address) {
    return own.address;
  }
  const b = await ask(
    `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${e}&longitude=${t}&localityLanguage=en`,
    3500,
  );
  if (b) {
    const y = b.locality || b.city || "";
    const g = shortState(b.principalSubdivision);
    const M =
      b.localityInfo?.administrative?.[b.localityInfo.administrative.length - 1]?.name || "";
    if (M && y && M !== y) {
      return `${M}, ${y}`;
    } else if (y) {
      return g ? `${y}, ${g}` : y;
    }
  }
  const x = await ask(
    `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${e}&lon=${t}&zoom=16`,
    4000,
    { headers: { Accept: "application/json" } },
  );
  const y = x?.address;
  if (y) {
    const M = y.road || y.street || y.pedestrian || y.suburb || "";
    const z = y.city || y.town || y.village || y.city_district || y.county || "";
    const A = shortState(y.state);
    if (M && z) {
      return `${M}, ${z}`;
    } else if (M) {
      return M;
    } else if (z) {
      return A ? `${z}, ${A}` : z;
    }
  }
  return x?.display_name?.split(",").slice(0, 2).join(",").trim() || null;
};

// The lookups that are not answered yet. Who asks for the same place waits for the same answer.
const openLookups = new Map();

export async function reverseGeocode(e, t) {
  if ((!e && !t) || (e === 0 && t === 0)) {
    return "";
  }
  const s = `${e.toFixed(4)},${t.toFixed(4)}`;
  if (reverseGeocodeCache.has(s)) {
    return reverseGeocodeCache.get(s);
  }
  if (Date.now() - failedLookups.get(s) < RETRY_AFTER) {
    return coordinateText(e, t);
  }
  if (!openLookups.has(s)) {
    const lookup = askServices(e, t)
      .catch(() => null)
      .then((address) => {
        openLookups.delete(s);
        if (address) reverseGeocodeCache.set(s, address);
        else failedLookups.set(s, Date.now());
        return address ?? coordinateText(e, t);
      });
    openLookups.set(s, lookup);
  }
  return openLookups.get(s);
}
