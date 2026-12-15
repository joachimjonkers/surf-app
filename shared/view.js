// What the watch shows for a forecast at a given moment. Runs on the watch (page/index.js),
// so a cached forecast stays correct offline: "TODAY", the highlighted hour, the NOW values
// and which days are shown all follow the clock, not the moment the phone fetched the data.
// Pure and clock-free (nowMs is passed in), so tools/e2e-phone.mjs can test it in Node.
//
// Input: the payload from app-side/forecast.js (at, tz, days[].date, days[].h, ...).

export const SHOW_DAYS = 3;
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

// Column of the current hour, or -1 outside the day's columns.
export function nowColumn(day, hour) {
  const step = day.h.length > 1 ? day.h[1] - day.h[0] : 1;
  return day.h.findIndex((h) => hour >= h - step / 2 && hour < h + step / 2);
}

// Hero values for one column. Label "NOW" for the current hour, else that column's hour.
function columnHero(day, j, isNow) {
  return {
    label: isNow ? "NOW" : `${pad2(day.h[j])}:00`,
    wave: (day.w[j] / 10).toFixed(1),
    per: day.p[j],
    wdir: compass(day.wd[j]),
    wind: String(day.k[j]),
    gust: day.g[j],
    from: day.d[j],
    cls: day.c[j],
  };
}

// The days to draw, from today (spot-local) on: [{ ...day, title, nowCol, hero }],
// plus the "updated" label. Days before today are dropped, so a forecast fetched
// yesterday starts at today's date. Empty days = the cache is too old to show.
export function viewDays(data, nowMs, count = SHOW_DAYS) {
  // Payloads from before v0.3 carry ready-made titles and hero values: show them as they are.
  if (data.at == null) return { days: data.days, updated: data.updated || "" };

  const now = spotClock(nowMs, data.tz);
  const fetched = spotClock(data.at, data.tz);
  const [, mo, d] = fetched.date.split("-").map(Number);
  const updated = fetched.date === now.date ? fetched.hhmm : `${d} ${MONTHS[mo - 1]} ${fetched.hhmm}`;

  const days = data.days
    .filter((day) => day.date >= now.date)
    .slice(0, count)
    .map((day) => {
      if (day.date !== now.date) return { ...day, nowCol: -1, hero: day.sum };
      const nowCol = nowColumn(day, now.hour);
      // Before sunrise / after sunset: the nearest column, labelled with its hour.
      const j = nowCol >= 0 ? nowCol : now.hour < day.h[0] ? 0 : day.h.length - 1;
      return { ...day, title: `TODAY${day.title.slice(3)}`, nowCol, hero: columnHero(day, j, nowCol >= 0) };
    });
  return { days, updated };
}
