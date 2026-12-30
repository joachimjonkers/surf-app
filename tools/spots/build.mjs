#!/usr/bin/env node
// Builds shared/spots.js from catalogue.src.json and checks every spot against terrain data.
//
// For each spot it samples a ring of points around it (Open-Meteo elevation API, Copernicus
// 90 m DEM, where open water is exactly 0 m) and derives:
//   - facing: the compass bearing from the beach towards open water (mean of sea bearings)
//   - flags: inland / offshore / ambiguous coastline, so bad coordinates stand out
// With --reverse it also asks OpenStreetMap Nominatim for the place name and country
// (1 request per second, per their usage policy) to catch coordinates in the wrong town.
//
// Usage: node tools/spots/build.mjs [--reverse]
// Network results are cached in tools/spots/.cache.json, so reruns are fast.

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const SRC = join(here, "catalogue.src.json");
const CACHE = join(here, ".cache.json");
const OUT = join(root, "shared", "spots.js");
const UA = "tideline-catalogue-check/0.1 (personal project)";

// Open-Meteo counts every coordinate as one call (600/min, 10,000/day), so the ring is kept small.
const BEARINGS = Array.from({ length: 16 }, (_, i) => i * 22.5);
const RADII_KM = [0.6, 1.5];

const src = JSON.parse(readFileSync(SRC, "utf8"));
const cache = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, "utf8")) : { elev: {}, rev: {} };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function offset(lat, lon, bearingDeg, km) {
  const R = 6371;
  const b = (bearingDeg * Math.PI) / 180;
  const p1 = (lat * Math.PI) / 180;
  const l1 = (lon * Math.PI) / 180;
  const d = km / R;
  const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(b));
  const l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
  return [+((p2 * 180) / Math.PI).toFixed(5), +((l2 * 180) / Math.PI).toFixed(5)];
}

const key = ([a, b]) => `${a},${b}`;

async function fetchElevations(points) {
  const missing = [...new Set(points.map(key))].filter((k) => !(k in cache.elev));
  for (let i = 0; i < missing.length; i += 100) {
    const chunk = missing.slice(i, i + 100).map((k) => k.split(","));
    const url =
      "https://api.open-meteo.com/v1/elevation?latitude=" +
      chunk.map((c) => c[0]).join(",") +
      "&longitude=" +
      chunk.map((c) => c[1]).join(",");
    const res = await fetch(url, { headers: { "User-Agent": UA } });
    if (res.status === 429) {
      process.stdout.write("\nrate limited, waiting 65 s\n");
      await sleep(65000);
      i -= 100;
      continue;
    }
    if (!res.ok) throw new Error(`elevation ${res.status}: ${await res.text()}`);
    const { elevation } = await res.json();
    chunk.forEach((c, j) => (cache.elev[`${c[0]},${c[1]}`] = elevation[j]));
    writeFileSync(CACHE, JSON.stringify(cache));
    process.stdout.write(`\relevation ${Math.min(i + 100, missing.length)}/${missing.length}`);
    await sleep(10500); // stay under 600 coordinates per minute
  }
  if (missing.length) process.stdout.write("\n");
}

async function reverse(lat, lon) {
  const k = `${lat},${lon}`;
  if (k in cache.rev) return cache.rev[k];
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=13&lat=${lat}&lon=${lon}`;
  const res = await fetch(url, { headers: { "User-Agent": UA, "Accept-Language": "en" } });
  const j = res.ok ? await res.json() : {};
  const a = j.address || {};
  const out = {
    cc: (a.country_code || "").toUpperCase(),
    place: a.village || a.town || a.city || a.municipality || a.suburb || a.county || j.name || "",
  };
  cache.rev[k] = out;
  await sleep(1100);
  return out;
}

// OpenStreetMap files these under the country they belong to.
const TERRITORY = { RE: "FR", PF: "FR", PR: "US" };

const isSea = (e) => e === 0;

const spots = src.map(([id, name, country, region, lat, lon, facingOverride]) => ({
  id, name, country, region, lat, lon, facingOverride,
}));

const ringFor = (s) => RADII_KM.flatMap((r) => BEARINGS.map((b) => ({ r, b, p: offset(s.lat, s.lon, b, r) })));

await fetchElevations(spots.flatMap((s) => [[s.lat, s.lon], ...ringFor(s).map((x) => x.p)]));
writeFileSync(CACHE, JSON.stringify(cache));

const doReverse = process.argv.includes("--reverse");
const report = [];
for (const s of spots) {
  const ring = ringFor(s).map((x) => ({ ...x, sea: isSea(cache.elev[key(x.p)]) }));
  let n = 0, e = 0, count = 0;
  for (const x of ring) {
    if (!x.sea) continue;
    n += Math.cos((x.b * Math.PI) / 180);
    e += Math.sin((x.b * Math.PI) / 180);
    count++;
  }
  const frac = (r) => ring.filter((x) => x.r === r && x.sea).length / BEARINGS.length;
  const strength = count ? Math.hypot(n, e) / count : 0; // 1 = all sea in one direction
  const computed = count ? Math.round((((Math.atan2(e, n) * 180) / Math.PI + 360) % 360) / 5) * 5 % 360 : null;
  s.facing = s.facingOverride ?? computed;
  s.flags = [];
  if (frac(0.6) === 0 && frac(1.5) === 0) s.flags.push("INLAND");
  // With a facing set by hand these two are settled.
  if (s.facingOverride == null && frac(0.6) > 0.9) s.flags.push("OFFSHORE");
  if (s.facingOverride == null && count && strength < 0.35) s.flags.push("AMBIGUOUS");
  if (s.facing == null) s.flags.push("NO-FACING");
  if (doReverse) {
    const rv = await reverse(s.lat, s.lon);
    s.rev = rv;
    if (rv.cc && rv.cc !== s.country && TERRITORY[s.country] !== rv.cc) s.flags.push(`COUNTRY=${rv.cc}`);
    process.stdout.write(`\rreverse ${spots.indexOf(s) + 1}/${spots.length}`);
    writeFileSync(CACHE, JSON.stringify(cache));
  }
  report.push(
    [
      s.id.padEnd(18),
      s.country,
      String(s.facing).padStart(4) + (s.facingOverride != null ? "*" : " "),
      `sea ${frac(0.6).toFixed(2)}/${frac(1.5).toFixed(2)}`,
      `str ${strength.toFixed(2)}`,
      s.rev ? `@ ${s.rev.place}` : "",
      s.flags.join(" "),
    ].join("  ")
  );
}
if (doReverse) process.stdout.write("\n");
console.log(report.join("\n"));

const flagged = spots.filter((s) => s.flags.length);
console.log(`\n${spots.length} spots, ${flagged.length} flagged`);

const lines = spots.map((s) =>
  `  { id: ${JSON.stringify(s.id)}, name: ${JSON.stringify(s.name)}, country: ${JSON.stringify(s.country)}, region: ${JSON.stringify(s.region)}, lat: ${s.lat}, lon: ${s.lon}, facing: ${s.facing} },`
);
writeFileSync(
  OUT,
  `// Generated by tools/spots/build.mjs from tools/spots/catalogue.src.json. Do not edit by hand.
// facing = compass bearing from the beach towards open water, derived from terrain data
// (or set by hand in the source as a 7th value). Wind blowing FROM this bearing is onshore;
// wind from the opposite bearing is offshore.
export const SPOTS = [
${lines.join("\n")}
];
`
);
console.log(`wrote ${OUT}`);
