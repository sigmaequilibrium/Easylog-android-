export function formatDuration(durationSeconds) {
  const t = Math.floor(durationSeconds / 3600);
  const s = Math.floor((durationSeconds % 3600) / 60);
  const o = Math.floor(durationSeconds % 60);
  const a = (d) => d.toString().padStart(2, "0");
  if (t > 0) {
    return `${t}:${a(s)}:${a(o)}`;
  }
  return `${a(s)}:${a(o)}`;
}

// A distance with one decimal at most.
export const formatDistance = (distance) =>
  (distance || 0).toLocaleString(undefined, { maximumFractionDigits: 1 });

// An odometer reading in whole units, as on the dashboard.
export const formatOdometer = (reading) => Math.round(reading).toLocaleString();
