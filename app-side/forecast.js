// Turns raw Open-Meteo responses into the compact payload the watch draws.
// Pure function, no I/O, so it can be tested in Node (tools/forecast-check.mjs).
//
// Payload (all strings ASCII, numbers small ints, to keep the BLE message small).
// Nothing in it depends on "now": the watch works out today, the current hour and the
// NOW values itself (shared/view.js), so a cached forecast stays right offline.
// {
//   v: 2,                        payload version; the watch ignores caches of another version
//   spot: "Scheveningen", km: 3 | null,
//   at: 1765792800000 (fetch time, epoch ms), tz: 3600 (spot UTC offset, s),
//   days: [{                     4 days from the fetch date, so a cache from yesterday still has 3
//     date: "2026-12-15", title: "MON 15 DEC" (the watch swaps in TODAY), sun: "08:45 - 16:30",
//     h0: 9, step: 1             first hour, and hours per chart column (2 when daylight has
//                                more than MAX_COLS hours). A column covers h .. h + step.
//     Hourly from h0, also with 2-hour columns, so the NOW values are always this hour's:
//     w: [13, ...]               wave height, dm
//     p: [5, ...]                wave period, s
//     wd: [250, ...]             wave direction FROM, degrees
//     k: [31, ...]               wind, km/h
//     g: [45, ...]               gusts, km/h
//     d: [225, ...]              wind FROM, degrees
//     c: [1, ...]                wind class: 0 offshore, 1 cross-shore, 2 onshore
//     tide: [0..100, ...]        water level every half column over the whole chart width
//                                (h0 .. end of the last column), scaled to the day's min..max
//     ev: [["L", "12:16", 0.46, 3], ...]   tide turns in the window: type, time, x 0..1, level 0..100
//     before: "HIGH 05:58" | null, after: "HIGH 18:30" | null   nearest turns outside the window
//     sum: { label: "DAYLIGHT", wave: "1.1-1.4", per: 5, wdir: "WSW", wind: "17-29", gust: 41, cls: 1, from: 225 }
//   }]
// }

import { compass, PAYLOAD_VERSION } from "../shared/view.js";

const DAYS = 4;
// Up to 11 one-hour columns (winter, also in the Canaries); longer days get 2-hour columns.
const MAX_COLS = 11;
const MIN_COLS = 5; // very short winter days in the far north
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const WEEKDAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];

const angDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
const pad2 = (n) => (n < 10 ? "0" : "") + n;
const hhmm = (t) => {
  let h = Math.floor(t);
  let mi = Math.round((t - h) * 60);
  if (mi === 60) { h += 1; mi = 0; }
  return pad2(((h % 24) + 24) % 24) + ":" + pad2(mi);
};
const toHours = (iso) => +iso.slice(11, 13) + +iso.slice(14, 16) / 60;

// 0 offshore, 1 cross-shore, 2 onshore. facing = bearing from beach to sea.
export function windClass(fromDeg, facing) {
  const d = angDiff(fromDeg, facing); // 0 = blowing straight onto the beach
  return d <= 45 ? 2 : d >= 135 ? 0 : 1;
}

// Local extremes of an hourly series, refined to ~minutes with a parabola.
// Returns [{ type: "H"|"L", t: hours since start of series, v: level }].
// Small wobbles in the model (e.g. +0.08 m mid-ebb at Texel) would show up as an
// extra low and high, so adjacent turns closer than 15% of the range are dropped in pairs.
export function tideTurns(series) {
  const valid = series.filter((v) => v != null);
  const minStep = 0.15 * (Math.max(...valid) - Math.min(...valid));
  const out = [];
  for (let i = 1; i < series.length - 1; i++) {
    const a = series[i - 1], b = series[i], c = series[i + 1];
    if (a == null || b == null || c == null) continue;
    const hi = b > a && b >= c;
    const lo = b < a && b <= c;
    if (!hi && !lo) continue;
    const den = a - 2 * b + c;
    out.push({ type: hi ? "H" : "L", t: i + (den ? (a - c) / (2 * den) : 0), v: b });
  }
  // Remove the smallest wobble first, so a real turn next to a wobble survives.
  for (;;) {
    let best = -1;
    let bestDiff = minStep;
    for (let i = 0; i < out.length - 1; i++) {
      const diff = Math.abs(out[i].v - out[i + 1].v);
      if (diff < bestDiff) { bestDiff = diff; best = i; }
    }
    if (best < 0) break;
    out.splice(best, 2);
  }
  return out;
}

function levelAt(series, t) {
  t = Math.min(t, series.length - 1); // the last column can end at midnight of the last day
  const i = Math.floor(t);
  const a = series[i], b = series[i + 1];
  if (a == null) return b;
  if (b == null) return a;
  return a + (b - a) * (t - i);
}

// "MON 15 DEC": always three letters first, so the watch can swap in "TODAY".
function dayTitle(isoDate) {
  const [y, mo, d] = isoDate.split("-").map(Number);
  const wd = WEEKDAYS[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()];
  return `${wd} ${d} ${MONTHS[mo - 1]}`;
}

// The hours to chart for one day, and the text for its sun line. Far north (Lofoten) there are
// days without sunrise (Open-Meteo: 00:00 to 00:00 the same day) or without sunset (00:00 to
// 00:00 the next day), and days with only an hour or two of light.
export function dayWindow(sunrise, sunset) {
  const sr = toHours(sunrise);
  const ss = toHours(sunset) + (sunset.slice(0, 10) > sunrise.slice(0, 10) ? 24 : 0);
  if (ss <= sr) return { first: 9, last: 15, sun: "POLAR NIGHT", label: "DAYTIME" };
  if (ss - sr >= 24) return { first: 4, last: 23, sun: "MIDNIGHT SUN", label: "DAYLIGHT" };
  let first = Math.ceil(sr);
  let last = Math.min(23, Math.floor(ss));
  while (last - first + 1 < MIN_COLS) {
    if (first > 0) first--;
    if (last - first + 1 < MIN_COLS && last < 23) last++;
  }
  return { first, last, sun: `${sunrise.slice(11)} - ${sunset.slice(11)}`, label: "DAYLIGHT" };
}

export function buildForecast(marine, wx, spot, nowMs) {
  const mh = marine.hourly;
  const wh = wx.hourly;
  const level = mh.sea_level_height_msl;

  // Spot-local "now" from the API's UTC offset (the phone may be in another zone).
  const local = new Date(nowMs + (wx.utc_offset_seconds || 0) * 1000);
  const todayIso = local.toISOString().slice(0, 10);
  const startDay = Math.max(0, wx.daily.time.indexOf(todayIso));

  const turns = tideTurns(level);
  const days = [];

  for (let di = startDay; di < Math.min(startDay + DAYS, wx.daily.time.length); di++) {
    const base = di * 24;
    const { first, last, sun, label } = dayWindow(wx.daily.sunrise[di], wx.daily.sunset[di]);
    const step = last - first + 1 > MAX_COLS ? 2 : 1;
    const cols = [];
    for (let h = first; h <= last && cols.length < MAX_COLS; h += step) cols.push(h);

    // Hourly values for every hour the columns cover.
    const end = cols[cols.length - 1] + step;
    const w = [], k = [], d = [], c = [], per = [], gust = [], wdeg = [];
    for (let h = first; h < Math.min(end, 24); h++) {
      const i = base + h;
      w.push(Math.round(mh.wave_height[i] * 10));
      per.push(Math.round(mh.wave_period[i]));
      k.push(Math.round(wh.wind_speed_10m[i]));
      gust.push(Math.round(wh.wind_gusts_10m[i]));
      d.push(Math.round(wh.wind_direction_10m[i]));
      c.push(windClass(wh.wind_direction_10m[i], spot.facing));
      wdeg.push(Math.round(mh.wave_direction[i]));
    }

    // Tide over the chart window, in hours of this day: each column covers h .. h + step.
    const t0 = first;
    const t1 = end;
    const dayLevels = level.slice(base, base + 24).filter((v) => v != null);
    const lo = Math.min(...dayLevels);
    const hi = Math.max(...dayLevels);
    // The chart can end at midnight, where the level may just pass this day's range.
    const scale = (v) => Math.max(0, Math.min(100, Math.round(((v - lo) / (hi - lo || 1)) * 100)));
    const tide = [];
    for (let t = t0; t <= t1 + 1e-6; t += step / 2) tide.push(scale(levelAt(level, base + t)));

    const dayTurns = turns.map((e) => ({ type: e.type, t: e.t - base }));
    const ev = dayTurns
      .filter((e) => e.t >= t0 && e.t <= t1)
      .map((e) => [e.type, hhmm(e.t), +((e.t - t0) / (t1 - t0)).toFixed(3), scale(levelAt(level, base + e.t))]);
    const prev = [...dayTurns].reverse().find((e) => e.t < t0);
    const next = dayTurns.find((e) => e.t > t1);
    const name = (e) => (e ? `${e.type === "H" ? "HIGH" : "LOW"} ${hhmm(e.t)}` : null);

    // Daylight summary, shown for days other than today.
    const mid = Math.floor(w.length / 2);
    const wLo = (Math.min(...w) / 10).toFixed(1), wHi = (Math.max(...w) / 10).toFixed(1);
    const kLo = Math.min(...k), kHi = Math.max(...k);
    const sum = {
      label,
      wave: wLo === wHi ? wLo : `${wLo}-${wHi}`,
      per: per[mid],
      wdir: compass(wdeg[mid]),
      wind: kLo === kHi ? String(kLo) : `${kLo}-${kHi}`,
      gust: Math.max(...gust),
      from: d[mid],
      cls: c[mid],
    };

    days.push({
      date: wx.daily.time[di],
      title: dayTitle(wx.daily.time[di]),
      sun,
      h0: first, step, w, p: per, wd: wdeg, k, g: gust, d, c, tide, ev,
      before: name(prev), after: name(next),
      sum,
    });
  }

  return {
    v: PAYLOAD_VERSION,
    spot: spot.name,
    km: spot.distanceKm == null ? null : spot.distanceKm,
    at: nowMs,
    tz: wx.utc_offset_seconds || 0,
    days,
  };
}
