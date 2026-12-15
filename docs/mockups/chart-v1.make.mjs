// Mockup generator for the v0.2 "Chart" screen: real Open-Meteo data -> 480x480 HTML per day.
import { readFileSync, writeFileSync } from "node:fs";

const dir = new URL(".", import.meta.url).pathname;
const m = JSON.parse(readFileSync(dir + "marine.json", "utf8")).hourly;
const w = JSON.parse(readFileSync(dir + "wx.json", "utf8"));
const SPOT = { name: "Scheveningen", facing: 310, km: 3 };
const NOW_HOUR = 9; // mockup "now": today 09:xx

const C = {
  bg: "#000",
  muted: "#8a9aa5",
  dim: "#4a5860",
  accent: "#3fc1e8",
  off: "#3ddc84",
  cross: "#f5b83d",
  on: "#ff5a4f",
  tideFill: "#0d2a38",
  tideLine: "#2f7fa3",
};

const hourIdx = (day, h) => day * 24 + h;
const angDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
function windClass(fromDeg) {
  const d = angDiff(fromDeg, SPOT.facing); // 0 = straight onshore
  return d <= 45 ? "on" : d >= 135 ? "off" : "cross";
}
const COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
const compass = (d) => COMPASS[Math.round(d / 22.5) % 16];
const periodColor = (p) => (p < 6 ? "#5f8ea0" : p < 9 ? "#3fc1e8" : p < 12 ? "#2b8cff" : "#7a5cff");
const fmtT = (t) => `${String(Math.floor(t)).padStart(2, "0")}:${String(Math.round((t % 1) * 60) % 60).padStart(2, "0")}`;

// Arrow glyph pointing up (north), centred on 0,0.
const arrow = (x, y, deg, size, color) =>
  `<g transform="translate(${x},${y}) rotate(${deg}) scale(${size / 24})">
     <path d="M0,-12 L8,2 L2.6,0.6 L2.6,12 L-2.6,12 L-2.6,0.6 L-8,2 Z" fill="${color}"/>
   </g>`;

function tideEvents(day) {
  // local extremes over the whole day (+1 h either side), refined with a parabola
  const ev = [];
  for (let h = 0; h < 24; h++) {
    const i = hourIdx(day, h);
    const [a, b, c] = [m.sea_level_height_msl[i - 1], m.sea_level_height_msl[i], m.sea_level_height_msl[i + 1]];
    if (a == null || c == null) continue;
    const hi = b > a && b >= c, lo = b < a && b <= c;
    if (!hi && !lo) continue;
    const den = a - 2 * b + c;
    const off = den ? (a - c) / (2 * den) : 0;
    ev.push({ type: hi ? "H" : "L", t: h + off, v: b });
  }
  return ev;
}

function render(day) {
  const sunrise = w.daily.sunrise[day].slice(11);
  const sunset = w.daily.sunset[day].slice(11);
  const sr = +sunrise.slice(0, 2) + +sunrise.slice(3) / 60;
  const ss = +sunset.slice(0, 2) + +sunset.slice(3) / 60;
  const first = Math.ceil(sr), last = Math.floor(ss);
  const hours = [];
  for (let h = first; h <= last; h++) hours.push(h);

  const X0 = 74, X1 = 406, colW = (X1 - X0) / hours.length;
  const cx = (k) => X0 + colW * (k + 0.5);
  const tX = (t) => X0 + (t - (first - 0.5)) * colW;

  // chart geometry
  const TOP = 196, BASE = 316; // bars: TOP..BASE
  const T_TOP = 186, T_BOT = 226; // tide band
  const rows = hours.map((h) => {
    const i = hourIdx(day, h);
    return {
      h,
      wave: m.wave_height[i], per: m.wave_period[i],
      wind: w.hourly.wind_speed_10m[i], gust: w.hourly.wind_gusts_10m[i], wdir: w.hourly.wind_direction_10m[i],
    };
  });
  // one scale for all three days so the bars compare across days
  const maxWave = Math.max(1.5, ...m.wave_height.slice(0, 72).filter((v) => v != null));
  const barH = (v) => Math.max(6, (v / maxWave) * 44);

  // tide curve over the daylight window
  const tvals = [];
  for (let t = first - 0.5; t <= last + 0.5001; t += 0.25) {
    const i0 = Math.floor(t), f = t - i0;
    const a = m.sea_level_height_msl[hourIdx(day, i0)], b = m.sea_level_height_msl[hourIdx(day, i0 + 1)];
    tvals.push([t, a + (b - a) * f]);
  }
  const dayLevels = Array.from({ length: 24 }, (_, h) => m.sea_level_height_msl[hourIdx(day, h)]);
  const tmin = Math.min(...dayLevels), tmax = Math.max(...dayLevels);
  const tY = (v) => T_BOT - ((v - tmin) / (tmax - tmin)) * (T_BOT - T_TOP);
  const tidePath = tvals.map(([t, v], k) => `${k ? "L" : "M"}${tX(t).toFixed(1)},${tY(v).toFixed(1)}`).join(" ");
  const tideArea = `${tidePath} L${tX(last + 0.5)},${T_BOT + 4} L${tX(first - 0.5)},${T_BOT + 4} Z`;

  const ev = tideEvents(day);
  const inWin = ev.filter((e) => e.t >= first - 0.5 && e.t <= last + 0.5);
  const before = [...ev].reverse().find((e) => e.t < first - 0.5);
  const after = ev.find((e) => e.t > last + 0.5);

  const isToday = day === 0;
  const heroIdx = isToday ? hourIdx(0, NOW_HOUR) : null;
  let hero;
  if (isToday) {
    hero = {
      label: "NOW",
      wave: m.wave_height[heroIdx].toFixed(1), per: Math.round(m.wave_period[heroIdx]), wdirTxt: compass(m.wave_direction[heroIdx]),
      wind: Math.round(w.hourly.wind_speed_10m[heroIdx]), gust: Math.round(w.hourly.wind_gusts_10m[heroIdx]),
      wfrom: w.hourly.wind_direction_10m[heroIdx],
    };
  } else {
    const ws = rows.map((r) => r.wave), kn = rows.map((r) => r.wind);
    const lo = Math.min(...ws).toFixed(1), hi = Math.max(...ws).toFixed(1);
    const mid = rows[Math.floor(rows.length / 2)];
    hero = {
      label: "DAYLIGHT",
      wave: lo === hi ? lo : `${lo}-${hi}`, per: Math.round(mid.per), wdirTxt: compass(m.wave_direction[hourIdx(day, mid.h)]),
      wind: `${Math.round(Math.min(...kn))}-${Math.round(Math.max(...kn))}`, gust: Math.round(Math.max(...rows.map((r) => r.gust))),
      wfrom: mid.wdir,
    };
  }
  const heroClass = windClass(hero.wfrom);
  const classWord = { off: "offshore", cross: "cross-shore", on: "onshore" }[heroClass];

  const date = new Date(w.daily.time[day] + "T12:00");
  const dayTxt = (isToday ? "TODAY" : date.toLocaleDateString("en-GB", { weekday: "short" }).toUpperCase()) +
    " " + date.toLocaleDateString("en-GB", { day: "numeric", month: "short" }).toUpperCase();

  const nowK = isToday ? hours.indexOf(NOW_HOUR) : -1;

  const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="480" height="480" viewBox="0 0 480 480">
  <defs>
    <clipPath id="round"><circle cx="240" cy="240" r="240"/></clipPath>
    <linearGradient id="tg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${C.tideLine}" stop-opacity="0.45"/>
      <stop offset="1" stop-color="${C.tideLine}" stop-opacity="0.04"/>
    </linearGradient>
  </defs>
  <rect width="480" height="480" fill="#2b2f31"/>
  <g clip-path="url(#round)">
    <rect width="480" height="480" fill="${C.bg}"/>

    <!-- header -->
    <text x="240" y="50" text-anchor="middle" class="spot">${SPOT.name}</text>
    <text x="240" y="76" text-anchor="middle" class="day">${dayTxt}<tspan fill="${C.dim}">  ·  ${SPOT.km} KM</tspan></text>

    <!-- hero: waves left, wind right -->
    <text x="158" y="100" text-anchor="middle" class="lbl">${hero.label} WAVES</text>
    <text x="158" y="142" text-anchor="middle" class="big${String(hero.wave).length > 3 ? " mid" : ""}" fill="${C.accent}">${hero.wave}<tspan class="unit" dx="2">m</tspan></text>
    <text x="158" y="166" text-anchor="middle" class="sub">${hero.per}s  ${hero.wdirTxt}</text>

    <line x1="240" y1="90" x2="240" y2="168" stroke="#1d262b" stroke-width="2"/>

    <text x="322" y="100" text-anchor="middle" class="lbl">${hero.label} WIND</text>
    ${arrow(String(hero.wind).length > 2 ? 254 : 278, 128, hero.wfrom + 180, 28, C[heroClass])}
    <text x="336" y="142" text-anchor="middle" class="big${String(hero.wind).length > 2 ? " mid" : ""}" fill="#fff">${hero.wind}<tspan class="unit" dx="2">kn</tspan></text>
    <text x="322" y="166" text-anchor="middle" class="sub"><tspan fill="${C[heroClass]}">${classWord}</tspan>  g${hero.gust}</text>

    <!-- chart -->
    ${nowK >= 0 ? `<rect x="${X0 + colW * nowK + 1}" y="${T_TOP - 6}" width="${colW - 2}" height="${BASE + 82 - T_TOP}" rx="8" fill="#ffffff" fill-opacity="0.07"/>` : ""}
    <path d="${tideArea}" fill="url(#tg)"/>
    <path d="${tidePath}" fill="none" stroke="#5fb8dc" stroke-width="3"/>

    ${rows.map((r, k) => {
      const hgt = barH(r.wave);
      return `<rect x="${(cx(k) - 11).toFixed(1)}" y="${(BASE - hgt).toFixed(1)}" width="22" height="${hgt.toFixed(1)}" rx="5" fill="${periodColor(r.per)}"/>
      <text x="${cx(k).toFixed(1)}" y="${(BASE - hgt - 7).toFixed(1)}" text-anchor="middle" class="val">${r.wave.toFixed(1)}</text>`;
    }).join("\n")}

    ${inWin.map((e) => {
      const x = tX(e.t), y = tY(m.sea_level_height_msl[hourIdx(day, Math.round(e.t))]);
      const ly = e.type === "H" ? TOP + 2 : BASE + 0;
      const dy = tY(e.v);
      const anchor = x < 150 ? "start" : x > 330 ? "end" : "middle";
      return `<circle cx="${x.toFixed(1)}" cy="${dy.toFixed(1)}" r="5" fill="${C.bg}" stroke="#7fd3f5" stroke-width="3"/>
      <text x="${x.toFixed(1)}" y="${(e.type === "H" ? dy + 24 : dy - 11).toFixed(1)}" text-anchor="${anchor}" class="tide">${e.type === "H" ? "HIGH" : "LOW"} ${fmtT(e.t)}</text>`;
    }).join("\n")}
    ${before ? `<text x="${X0 + 2}" y="${T_BOT + 22}" text-anchor="start" class="tide dimt">&lt; ${before.type === "H" ? "HIGH" : "LOW"} ${fmtT(before.t)}</text>` : ""}
    ${after ? `<text x="${X1 - 2}" y="${T_BOT + 22}" text-anchor="end" class="tide dimt">${after.type === "H" ? "HIGH" : "LOW"} ${fmtT(after.t)} &gt;</text>` : ""}

    <!-- hour axis -->
    ${hours.map((h, k) => `<text x="${cx(k).toFixed(1)}" y="${BASE + 21}" text-anchor="middle" class="hr${k === nowK ? " now" : ""}">${String(h).padStart(2, "0")}</text>`).join("\n")}

    <!-- wind row -->
    ${rows.map((r, k) => arrow(cx(k), BASE + 45, r.wdir + 180, 22, C[windClass(r.wdir)]) +
      `<text x="${cx(k).toFixed(1)}" y="${BASE + 78}" text-anchor="middle" class="kn">${Math.round(r.wind)}</text>`).join("\n")}

    <!-- sunrise / sunset + day dots -->
    <text x="240" y="424" text-anchor="middle" class="sun">☀ ${sunrise} – ${sunset}</text>
    ${[0, 1, 2].map((d) => `<circle cx="${226 + d * 14}" cy="446" r="4" fill="${d === day ? C.accent : "#33424a"}"/>`).join("")}
  </g>
</svg>`;

  return `<!doctype html><html><head><meta charset="utf-8"><style>
  html,body{margin:0;background:#2b2f31}
  text{font-family:Roboto,"Helvetica Neue",Arial,sans-serif}
  .spot{font-size:26px;fill:${C.muted};font-weight:500}
  .day{font-size:16px;fill:#cfd8dc;letter-spacing:1.5px;font-weight:600}
  .lbl{font-size:13px;fill:${C.muted};letter-spacing:1.5px;font-weight:600}
  .big{font-size:50px;font-weight:600;letter-spacing:-1px}
  .big.mid{font-size:38px}
  .unit{font-size:22px;font-weight:500;letter-spacing:0}
  .sub{font-size:19px;fill:#e6eef2;font-weight:500}
  .val{font-size:17px;fill:#e6eef2;font-weight:600}
  .tide{font-size:15px;fill:#7fd3f5;font-weight:700;letter-spacing:0.5px}
  .dimt{fill:#5a95ad;font-size:13px}
  .hr{font-size:15px;fill:${C.muted};font-weight:500}
  .hr.now{fill:#fff;font-weight:700}
  .kn{font-size:17px;fill:#e6eef2;font-weight:600}
  .sun{font-size:14px;fill:${C.dim};font-weight:500}
</style></head><body>${svg}</body></html>`;
}

for (const d of [0, 1, 2]) writeFileSync(`${dir}day${d}.html`, render(d));
console.log("wrote day0..2.html");
