// The live Aruba sky: the one signature move of the Wada 160 pass (18 Dec 2026).
// The sun's real position over Oranjestad is worked out on the phone (NOAA's short formula, no
// network) and handed to the stylesheet: --sun runs 0 at sunrise to 1 at sunset and moves the
// umber mark along the running head's rule; data-sky is day, gold (the hour around sunrise and
// sunset) or night, and warms or dims the cover photographs. Nothing here is invented: if the
// clock is right, the mark is where the sun is.

const LAT = 12.52, LON = -70.03;            // Oranjestad
const rad = Math.PI / 180;

/** Sunrise and sunset for the Aruba calendar day containing `at`, as Dates. */
export function sunTimes(at = new Date()) {
  // Aruba is UTC-4 all year; its calendar day starts at 04:00 UTC.
  const local = new Date(at.getTime() - 4 * 3600e3);
  const y = local.getUTCFullYear(), m = local.getUTCMonth(), d = local.getUTCDate();
  const n = Math.round((Date.UTC(y, m, d) - Date.UTC(y, 0, 1)) / 864e5) + 1;
  const g = 2 * Math.PI / 365 * (n - 1);
  const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const dec = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g)
    + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const ha = Math.acos(Math.cos(90.833 * rad) / (Math.cos(LAT * rad) * Math.cos(dec)) - Math.tan(LAT * rad) * Math.tan(dec)) / rad;
  const midnight = Date.UTC(y, m, d);       // minutes below are UTC minutes from this
  return { rise: new Date(midnight + (720 - 4 * (LON + ha) - eq) * 6e4), set: new Date(midnight + (720 - 4 * (LON - ha) - eq) * 6e4) };
}

/** 'day' | 'gold' | 'night', and the sun's progress across the day (0..1). */
export function skyAt(at = new Date()) {
  const { rise, set } = sunTimes(at);
  const t = at.getTime(), gold = 50 * 6e4;
  const sky = t < rise || t > set ? 'night' : (t - rise < gold || set - t < gold) ? 'gold' : 'day';
  return { sky, sun: Math.min(1, Math.max(0, (t - rise) / (set - rise))), rise, set };
}

export const arubaTime = (d) => d.toLocaleTimeString('en-US', { timeZone: 'America/Aruba', hour: 'numeric', minute: '2-digit' }).toLowerCase();

/** One line for the landing: when the sun goes down here today, or comes up next. */
export function sunLine(at = new Date()) {
  const { sky, set } = skyAt(at);
  if (sky !== 'night') return `The sun sets here at ${arubaTime(set)} today. The mark on the rule at the top is where it is now.`;
  const next = at > set ? sunTimes(new Date(at.getTime() + 864e5)).rise : sunTimes(at).rise;
  return `The sun is down. It comes up over the island at ${arubaTime(next)}.`;
}

export function startSky(root = document.documentElement) {
  const paint = () => { const { sky, sun } = skyAt(); root.dataset.sky = sky; root.style.setProperty('--sun', sun.toFixed(4)); };
  paint();
  setInterval(paint, 60e3);
}
