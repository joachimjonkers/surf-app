#!/usr/bin/env node
// Sanity checks for the generated catalogue and the nearest-spot lookup.
// Usage: node tools/spots/test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SPOTS } from "../../shared/spots.js";
import { nearestSpots, distanceKm, isValidLocation } from "../../shared/geo.js";
import { spotList } from "../../shared/spotlist.js";
import { VERSION } from "../../shared/version.js";

let failed = 0;
function check(name, fn) {
  try {
    fn();
    console.log(`ok    ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${name}\n      ${e.message}`);
  }
}

check("every spot has id, name, country, coordinates and a facing", () => {
  for (const s of SPOTS) {
    assert.ok(s.id && s.name && s.country && s.region, `incomplete: ${JSON.stringify(s)}`);
    assert.ok(Number.isFinite(s.lat) && Number.isFinite(s.lon), `coords: ${s.id}`);
    assert.ok(Number.isInteger(s.facing) && s.facing >= 0 && s.facing < 360, `facing: ${s.id}=${s.facing}`);
  }
});

check("ids are unique", () => {
  const ids = SPOTS.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
});

check("shared/version.js matches app.json", () => {
  const app = JSON.parse(readFileSync(new URL("../../app.json", import.meta.url), "utf8"));
  assert.equal(VERSION, app.app.version.name);
});

check("the settings page has a name for every country", () => {
  const page = readFileSync(new URL("../../setting/index.js", import.meta.url), "utf8");
  const table = page.slice(page.indexOf("const COUNTRY = {"), page.indexOf("};", page.indexOf("const COUNTRY = {")));
  for (const cc of new Set(SPOTS.map((s) => s.country))) assert.ok(table.includes(` ${cc}: "`), `no name for ${cc}`);
});

check("distance Scheveningen -> Zandvoort is about 34 km", () => {
  const a = SPOTS.find((s) => s.id === "scheveningen");
  const b = SPOTS.find((s) => s.id === "zandvoort");
  const d = distanceKm(a.lat, a.lon, b.lat, b.lon);
  assert.ok(d > 30 && d < 38, `got ${d}`);
});

const cases = [
  ["The Hague centre", 52.08, 4.31, ["scheveningen", "kijkduin"]],
  ["Haarlem", 52.38, 4.64, ["zandvoort", "bloemendaal"]],
  ["Hossegor town", 43.665, -1.40, ["hossegor-nord", "graviere", "estagnots", "capbreton"]],
  ["Lisbon", 38.72, -9.14, ["carcavelos", "caparica"]],
  ["Taghazout village", 30.545, -9.708, ["anchor-point", "panoramas"]],
  ["Ostend station", 51.228, 2.925, ["oostende"]],
  ["Newquay town", 50.415, -5.08, ["fistral"]],
  ["Sydney centre", -33.87, 151.21, ["bondi", "manly"]],
  ["Santa Cruz", 36.974, -122.03, ["steamer-lane"]],
  ["Florianopolis", -27.6, -48.55, ["joaquina"]],
  ["Suva (nearest is across the island, not across the date line)", -18.14, 178.44, ["cloudbreak"]],
];
for (const [label, lat, lon, expected] of cases) {
  check(`nearest to ${label} is one of ${expected.join("/")}`, () => {
    const [n] = nearestSpots(SPOTS, lat, lon, 1);
    assert.ok(expected.includes(n.id), `got ${n.id} (${n.distanceKm} km)`);
  });
}

check("nearestSpots returns n results sorted by distance", () => {
  const r = nearestSpots(SPOTS, 52.08, 4.31, 5);
  assert.equal(r.length, 5);
  for (let i = 1; i < r.length; i++) assert.ok(r[i].distanceKm >= r[i - 1].distanceKm);
});

check("isValidLocation rejects missing and 0,0 fixes", () => {
  assert.equal(isValidLocation(null), false);
  assert.equal(isValidLocation({}), false);
  assert.equal(isValidLocation({ lat: 0, lon: 0 }), false);
  assert.equal(isValidLocation({ lat: 52.1, lon: 4.3 }), true);
});

const ids = (l) => l.map((s) => s.id).join(",");
check("spot list without location: saved order, or the default spot", () => {
  assert.equal(ids(spotList([], [], null)), "scheveningen");
  assert.equal(ids(spotList(["zandvoort", "coxos"], [], {})), "zandvoort,coxos");
});
check("spot list with location: nearest first, then own spots by distance", () => {
  const hague = { lat: 52.08, lon: 4.31 };
  assert.equal(ids(spotList(["coxos", "zandvoort", "bogus"], [], hague)), "scheveningen,zandvoort,coxos");
  assert.equal(ids(spotList(["scheveningen", "zandvoort"], [], hague)), "scheveningen,zandvoort");
});
check("own pin can be the nearest spot; invalid pins are ignored", () => {
  const pin = { id: "custom-1", name: "Secret", lat: 52.081, lon: 4.311, facing: 300 };
  const bad = { id: "custom-2", name: "", lat: 99, lon: 4, facing: 0 };
  assert.equal(ids(spotList([], [pin, bad], { lat: 52.08, lon: 4.31 })), "custom-1");
});

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
