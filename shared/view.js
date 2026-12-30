// What the watch shows for a forecast at a given moment. Runs on the watch (page/index.js),
// so a cached forecast stays correct offline: "TODAY", the highlighted hour, the NOW values
// and which days are shown all follow the clock, not the moment the phone fetched the data.
// Pure and clock-free (nowMs is passed in), so tools/e2e-phone.mjs can test it in Node.
//
// Input: the payload from app-side/forecast.js (at, tz, days[].date, days[].h0, ...).

export const PAYLOAD_VERSION = 2; // raise when the payload changes shape: old caches are dropped
export const SHOW_DAYS = 3;
const MIN_WAVE_SCALE = 15; // dm: below 1.5 m the bars keep this scale, so small surf looks small
const COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

export const compass = (deg) => COMPASS[Math.round(deg / 22.5) % 16];
const pad2 = (n) => (n < 10 ? "0" : "") + n;

// Spot-local date ("2026-12-15") and hour (fractional) for an epoch time.
export function spotClock(ms, tz) {
  const local = new Date(ms + (tz || 0) * 1000);
  const iso = local.toISOString();
  return {
    date: iso.slice(0, 10),
    hour: local.getUTCHours() + local.getUTCMinutes() / 60,
    hhmm: iso.slice(11, 16),
  };
}

// When the forecast was fetched, in the user's own time zone (ltz, from the phone): it is
// compared with the time on the wrist. Everything else on the screen is about the spot and uses
// the spot's time. Forecasts cached by older versions have no ltz.
function updatedLabel(data, nowMs) {
  const tz = data.ltz == null ? data.tz : data.ltz;
  const at = spotClock(data.at, tz);
  if (at.date === spotClock(nowMs, tz).date) return at.hhmm;
  const [, mo, d] = at.date.split("-").map(Number);
  return `${d} ${MONTHS[mo - 1]} ${at.hhmm}`;
}

// Hero values for one hour (index into the hourly arrays). Label "NOW" for the current hour.
function hourHero(day, i, isNow) {
  return {
    label: isNow ? "NOW" : `${pad2(day.h0 + i)}:00`,
    wave: (day.w[i] / 10).toFixed(1),
    per: day.p[i],
    wdir: compass(day.wd[i]),
    wind: String(day.k[i]),
    gust: day.g[i],
    from: day.d[i],
    cls: day.c[i],
  };
}

// The hourly arrays reduced to what each chart column shows: the value at its first hour.
function columns(day) {
  const pick = (arr) => arr.filter((_, i) => i % day.step === 0);
  const h = pick(day.w.map((_, i) => day.h0 + i));
  return { h, w: pick(day.w), p: pick(day.p), k: pick(day.k), d: pick(day.d), c: pick(day.c) };
}

// The days to draw, from today (spot-local) on: [{ ...day, h, title, nowCol, nowF, hero }],
// the shared bar scale (maxWave, dm) and the "updated" label. Days before today are dropped,
// so a forecast fetched yesterday starts at today's date. Empty days = cache too old to show.
// nowCol: column whose hours contain the clock time, or -1. nowF: the exact time on the
// chart's x axis (0..1), or null. Both follow the clock hour: 17:40 belongs to 17, not 18.
export function viewDays(data, nowMs, count = SHOW_DAYS) {
  const now = spotClock(nowMs, data.tz);
  const updated = updatedLabel(data, nowMs);

  const shown = data.days.filter((day) => day.date >= now.date).slice(0, count);
  const maxWave = Math.max(MIN_WAVE_SCALE, ...shown.map((day) => Math.max(...day.w)));
  const days = shown.map((day) => {
    const cols = columns(day);
    if (day.date !== now.date) return { ...day, ...cols, nowCol: -1, nowF: null, hero: day.sum };
    const hours = day.w.length;
    const i = Math.floor(now.hour) - day.h0;
    const inside = i >= 0 && i < hours;
    // Before the first / after the last hour: the nearest one, labelled with its time.
    const j = Math.max(0, Math.min(hours - 1, i));
    return {
      ...day,
      ...cols,
      title: `TODAY${day.title.slice(3)}`,
      nowCol: inside ? Math.floor(i / day.step) : -1,
      nowF: inside ? (now.hour - day.h0) / (cols.h.length * day.step) : null,
      hero: hourHero(day, j, inside),
    };
  });
  return { days, maxWave, updated };
}
