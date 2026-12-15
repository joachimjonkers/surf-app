#!/usr/bin/env node
// Prints the watch payload for a catalogue spot from live Open-Meteo data.
// Usage: node tools/forecast-check.mjs [spotId]   (default: scheveningen)
import { SPOTS } from "../shared/spots.js";
import { buildForecast } from "../app-side/forecast.js";
import { viewDays } from "../shared/view.js";

const id = process.argv[2] || "scheveningen";
const spot = SPOTS.find((s) => s.id === id);
if (!spot) throw new Error(`unknown spot ${id}`);
const q = (o) => new URLSearchParams(o).toString();
const base = { latitude: spot.lat, longitude: spot.lon, timezone: "auto", forecast_days: 4 };
const [m, w] = await Promise.all([
  fetch(`https://marine-api.open-meteo.com/v1/marine?${q({ ...base, hourly: "wave_height,wave_period,wave_direction,sea_level_height_msl" })}`).then((r) => r.json()),
  fetch(`https://api.open-meteo.com/v1/forecast?${q({ ...base, hourly: "wind_speed_10m,wind_direction_10m,wind_gusts_10m", daily: "sunrise,sunset", wind_speed_unit: "kmh" })}`).then((r) => r.json()),
]);
const out = buildForecast(m, w, spot, Date.now());
console.log(`${JSON.stringify(out).length} bytes`);
const view = viewDays(out, Date.now());
console.log(`updated ${view.updated}, ${out.days.length} days sent, ${view.days.length} shown`);
for (const d of view.days) {
  console.log(`${d.title}  ${d.sun}  cols ${d.h.join(",")}  now=${d.nowCol}`);
  console.log(`  waves ${d.w.map((v) => v / 10).join(" ")} m | period ${d.p.join(" ")} s`);
  console.log(`  wind  ${d.k.join(" ")} km/h | class ${d.c.join("")} (0 off, 1 cross, 2 on)`);
  console.log(`  tide  ${d.ev.map((e) => e[0] + " " + e[1]).join(", ") || "-"}  before: ${d.before}  after: ${d.after}`);
  console.log(`  hero  ${JSON.stringify(d.hero)}`);
}
