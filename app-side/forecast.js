// Turns raw Open-Meteo responses into the compact payload the watch draws.
// Pure function, no I/O, so it can be tested in Node (tools/forecast-check.mjs).
//
// Payload (all strings ASCII, numbers small ints, to keep the BLE message small):
// {
//   spot: "Scheveningen", km: 3 | null, updated: "09:00", maxWave: 15 (dm, shared bar scale),
//   days: [{
//     title: "TODAY 15 DEC", sun: "08:45 - 16:30",
//     h: [9, 10, ...]            column hours (1 h, or 2 h when daylight has more than 10 hours)
//     w: [13, ...]               wave height, dm
//     p: [5, ...]                wave period, s
//     k: [31, ...]               wind, km/h
//     d: [225, ...]              wind FROM, degrees
//     c: [1, ...]                wind class: 0 offshore, 1 cross-shore, 2 onshore
//     tide: [0..100, ...]        water level every half column, scaled to the day's min..max
//     ev: [["L", "12:16", 0.46, 3], ...]   tide turns in the window: type, time, x 0..1, level 0..100
//     before: "HIGH 05:58" | null, after: "HIGH 18:30" | null   nearest turns outside the window
//     nowCol: 0 | -1             column of the current hour (today only)
//     hero: { label: "NOW", wave: "1.3", per: 5, wdir: "WSW", wind: "17", gust: 29, cls: 1, from: 225 }
//   }]
// }

const DAYS = 3;
// Up to 10 one-hour columns (winter/spring days); longer days switch to 2-hour columns.
const MAX_COLS = 10;
const COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const WEEKDAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];

const compass = (deg) => COMPASS[Math.round(deg / 22.5) % 16];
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
  const i = Math.floor(t);
  const a = series[i], b = series[i + 1];
  if (a == null) return b;
  if (b == null) return a;
  return a + (b - a) * (t - i);
}

function dayTitle(isoDate, isToday) {
  const [y, mo, d] = isoDate.split("-").map(Number);
  const wd = WEEKDAYS[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()];
  return `${isToday ? "TODAY" : wd} ${d} ${MONTHS[mo - 1]}`;
}

export function buildForecast(marine, wx, spot, nowMs) {
  const mh = marine.hourly;
  const wh = wx.hourly;
  const level = mh.sea_level_height_msl;

  // Spot-local "now" from the API's UTC offset (the phone may be in another zone).
  const local = new Date(nowMs + (wx.utc_offset_seconds || 0) * 1000);
  const todayIso = local.toISOString().slice(0, 10);
  const nowHour = local.getUTCHours();
  const startDay = Math.max(0, wx.daily.time.indexOf(todayIso));

  const turns = tideTurns(level);
  const days = [];
  let maxWave = 15;

  for (let di = startDay; di < Math.min(startDay + DAYS, wx.daily.time.length); di++) {
    const base = di * 24;
    const sr = toHours(wx.daily.sunrise[di]);
    const ss = toHours(wx.daily.sunset[di]);
    let first = Math.ceil(sr);
    const last = Math.floor(ss);
    const step = last - first + 1 > MAX_COLS ? 2 : 1;
    const cols = [];
    for (let h = first; h <= last && cols.length < MAX_COLS; h += step) cols.push(h);

    const w = [], k = [], d = [], c = [], per = [], gust = [];
    for (const h of cols) {
      const i = base + h;
      w.push(Math.round(mh.wave_height[i] * 10));
      per.push(mh.wave_period[i]);
      k.push(Math.round(wh.wind_speed_10m[i]));
      gust.push(Math.round(wh.wind_gusts_10m[i]));
      d.push(Math.round(wh.wind_direction_10m[i]));
      c.push(windClass(wh.wind_direction_10m[i], spot.facing));
    }
    maxWave = Math.max(maxWave, ...w);

    // Tide over the window [first - step/2, lastCol + step/2], in hours of this day.
    const t0 = cols[0] - step / 2;
    const t1 = cols[cols.length - 1] + step / 2;
    const dayLevels = level.slice(base, base + 24).filter((v) => v != null);
    const lo = Math.min(...dayLevels);
    const hi = Math.max(...dayLevels);
    const scale = (v) => Math.round(((v - lo) / (hi - lo || 1)) * 100);
    const tide = [];
    for (let t = t0; t <= t1 + 1e-6; t += step / 2) tide.push(scale(levelAt(level, base + t)));

    const dayTurns = turns.map((e) => ({ type: e.type, t: e.t - base }));
    const ev = dayTurns
      .filter((e) => e.t >= t0 && e.t <= t1)
      .map((e) => [e.type, hhmm(e.t), +((e.t - t0) / (t1 - t0)).toFixed(3), scale(levelAt(level, base + e.t))]);
    const prev = [...dayTurns].reverse().find((e) => e.t < t0);
    const next = dayTurns.find((e) => e.t > t1);
    const name = (e) => (e ? `${e.type === "H" ? "HIGH" : "LOW"} ${hhmm(e.t)}` : null);

    const isToday = di === startDay;
    let hero;
    if (isToday) {
      const i = base + nowHour;
      hero = {
        label: "NOW",
        wave: mh.wave_height[i].toFixed(1),
        per: Math.round(mh.wave_period[i]),
        wdir: compass(mh.wave_direction[i]),
        wind: String(Math.round(wh.wind_speed_10m[i])),
        gust: Math.round(wh.wind_gusts_10m[i]),
        from: Math.round(wh.wind_direction_10m[i]),
        cls: windClass(wh.wind_direction_10m[i], spot.facing),
      };
    } else {
      const mid = Math.floor(cols.length / 2);
      const wLo = (Math.min(...w) / 10).toFixed(1), wHi = (Math.max(...w) / 10).toFixed(1);
      const kLo = Math.min(...k), kHi = Math.max(...k);
      hero = {
        label: "DAYLIGHT",
        wave: wLo === wHi ? wLo : `${wLo}-${wHi}`,
        per: Math.round(per[mid]),
        wdir: compass(mh.wave_direction[base + cols[mid]]),
        wind: kLo === kHi ? String(kLo) : `${kLo}-${kHi}`,
        gust: Math.max(...gust),
        from: d[mid],
        cls: c[mid],
      };
    }

    days.push({
      title: dayTitle(wx.daily.time[di], isToday),
      sun: `${wx.daily.sunrise[di].slice(11)} - ${wx.daily.sunset[di].slice(11)}`,
      h: cols, w, p: per.map((v) => Math.round(v)), k, d, c, tide, ev,
      before: name(prev), after: name(next),
      nowCol: isToday ? cols.findIndex((h) => nowHour >= h - step / 2 && nowHour < h + step / 2) : -1,
      hero,
    });
  }

  return {
    spot: spot.name,
    km: spot.distanceKm == null ? null : spot.distanceKm,
    updated: pad2(nowHour) + ":" + pad2(local.getUTCMinutes()),
    maxWave,
    days,
  };
}
