#!/usr/bin/env node
// Sanity checks for the generated catalogue and the nearest-spot lookup.
// Usage: node tools/spots/test.mjs
import assert from "node:assert/strict";
import { SPOTS } from "../../shared/spots.js";
import { nearestSpots, distanceKm, isValidLocation } from "../../shared/geo.js";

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

check("only the six requested countries", () => {
  const cc = new Set(SPOTS.map((s) => s.country));
  assert.deepEqual([...cc].sort(), ["BE", "ES", "FR", "MA", "NL", "PT"]);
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

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
