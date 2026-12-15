#!/usr/bin/env node
// End-to-end test of the phone side (app-side/service.js) against live Open-Meteo, with a
// fetch that behaves like the REAL Zepp phone app instead of the simulator:
//   - it percent-encodes the URL again before sending it (the cause of the 2026-12-15 bug:
//     "," sent as "%2C" arrived as "%252C" and Open-Meteo rejected the request), and
//   - it hands the body back as a string.
// Then it checks the payload the watch would receive, for every catalogue spot and for the
// spot-list scenarios (no GPS, saved spots, own pins, switching, unknown spot).
//
// Usage: node tools/e2e-phone.mjs            (all 133 spots + scenarios, ~1 minute)
//        node tools/e2e-phone.mjs --quick    (scenarios only)
import assert from "node:assert/strict";
import { SPOTS } from "../shared/spots.js";
import { handleGetForecast, forecastUrls, query } from "../app-side/service.js";
import { viewDays, spotClock } from "../shared/view.js";

const quick = process.argv.includes("--quick");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Like the Zepp phone app: encode the URL once more, return { status, body: string }.
const phoneRewrite = (url) => encodeURI(url);
async function phoneFetch({ url, method }) {
  const r = await fetch(phoneRewrite(url), { method });
  return { status: r.status, body: await r.text() };
}

const memoryStorage = (obj = {}) => ({ getItem: (k) => (k in obj ? obj[k] : undefined) });

let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    console.log(`ok    ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${name}\n      ${e.message}`);
  }
}

// The watch's expectations of a payload (see page/index.js).
function assertPayload(answer, label) {
  assert.ok(answer.ok, `${label}: ${answer.error}`);
  const d = answer.data;
  const json = JSON.stringify(d);
  assert.ok(json.length < 4000, `${label}: payload ${json.length} bytes`);
  assert.ok(/^[\x20-\x7e]*$/.test(json), `${label}: non-ASCII text in payload`);
  assert.equal(d.days.length, 4, `${label}: days`);
  assert.ok(Number.isInteger(d.at) && Number.isInteger(d.tz), `${label}: at/tz`);
  assert.ok(Array.isArray(d.list) && d.list.length >= 1, `${label}: list`);
  assert.equal(d.list[d.index][0], d.spotId, `${label}: index/list mismatch`);
  for (const day of d.days) {
    const n = day.h.length;
    assert.ok(n >= 5 && n <= 10, `${label}: ${n} columns`);
    for (const k of ["w", "p", "k", "g", "d", "c", "wd"]) assert.equal(day[k].length, n, `${label}: ${k} length`);
    assert.ok(/^\d{4}-\d\d-\d\d$/.test(day.date) && /^[A-Z]{3} /.test(day.title), `${label}: date/title`);
    assert.ok(day.w.every((v) => Number.isInteger(v) && v >= 0), `${label}: wave values ${day.w}`);
    assert.ok(day.c.every((v) => v === 0 || v === 1 || v === 2), `${label}: wind classes`);
    assert.ok(day.tide.length >= 3 && day.tide.every((v) => v >= 0 && v <= 100), `${label}: tide`);
    assert.ok(day.sum && typeof day.sum.wave === "string", `${label}: daylight summary`);
  }
  // What the watch draws right after the fetch: today + 2 days, today highlighted when in daylight.
  const v = viewDays(d, d.at);
  assert.equal(v.days.length, 3, `${label}: shown days`);
  assert.ok(v.days[0].title.startsWith("TODAY"), `${label}: today title ${v.days[0].title}`);
  assert.ok(v.days.every((day) => day.hero && typeof day.hero.wave === "string"), `${label}: hero`);
  return d;
}

// The watch keeps a cached forecast and redraws it from the clock (shared/view.js).
await check("cached forecast follows the clock offline", async () => {
  const a = assertPayload(
    await handleGetForecast({ lat: 52.08, lon: 4.27 }, memoryStorage(), phoneFetch), "cache"
  );
  const H = 3600e3;
  // A spot-local time on the fetch date at a given hour.
  const day0 = a.days[0];
  const at = (dayIdx, hour) => Date.parse(`${a.days[dayIdx].date}T00:00:00Z`) - a.tz * 1000 + hour * H;
  const first = day0.h[0];
  const second = day0.h[1];

  // In daylight: the highlight sits on the current hour's column, NOW values from that column.
  let v = viewDays(a, at(0, first + 0.25));
  assert.equal(v.days[0].nowCol, 0);
  assert.equal(v.days[0].hero.label, "NOW");
  assert.equal(v.days[0].hero.wind, String(day0.k[0]));
  v = viewDays(a, at(0, second + 0.25));
  assert.equal(v.days[0].nowCol, 1, "highlight moved one column on");
  assert.equal(v.days[0].hero.wind, String(day0.k[1]));

  // Before sunrise: no highlight, hero = first column, labelled with its hour.
  v = viewDays(a, at(0, 3));
  assert.equal(v.days[0].nowCol, -1);
  assert.equal(v.days[0].hero.label, `${String(first).padStart(2, "0")}:00`);

  // Next day, no phone: tomorrow becomes TODAY, three days still shown, update date in the label.
  v = viewDays(a, at(1, a.days[1].h[2] + 0.1));
  assert.equal(v.days.length, 3);
  assert.equal(v.days[0].date, a.days[1].date);
  assert.ok(v.days[0].title.startsWith("TODAY"), v.days[0].title);
  assert.equal(v.days[0].nowCol, 2);
  assert.equal(v.days[1].hero.label, "DAYLIGHT");
  assert.ok(/^\d+ [A-Z]{3} \d\d:\d\d$/.test(v.updated), `updated label ${v.updated}`);
  assert.equal(viewDays(a, a.at).updated, spotClock(a.at, a.tz).hhmm);

  // Three days later one day is left; after four nothing (the watch then asks for the phone).
  assert.equal(viewDays(a, at(3, 12)).days.length, 1);
  assert.equal(viewDays(a, at(3, 12) + 24 * H).days.length, 0);

  // Cache written by v0.2 (no at/tz): shown as it was.
  const legacy = { days: [{ title: "TODAY 1 JAN" }], updated: "09:00" };
  assert.deepEqual(viewDays(legacy, Date.now()), { days: legacy.days, updated: "09:00" });
});

await check("URLs survive the phone's extra encoding unchanged", async () => {
  for (const s of SPOTS) {
    for (const url of Object.values(forecastUrls(s))) assert.equal(phoneRewrite(url), url, url);
  }
});

await check("the old encoder would have failed on the phone (regression guard)", async () => {
  const oldQuery = (p) => Object.keys(p).map((k) => `${k}=${encodeURIComponent(p[k])}`).join("&");
  const url = `https://marine-api.open-meteo.com/v1/marine?${oldQuery({ latitude: 52.11, longitude: 4.27, hourly: "wave_height,wave_period" })}`;
  const r = await phoneFetch({ url, method: "GET" });
  assert.ok(/Cannot initialize/.test(r.body), `expected Open-Meteo to reject it, got ${r.body.slice(0, 80)}`);
});

await check("query() still encodes unsafe characters", async () => {
  assert.equal(query({ a: "x y/z", b: "1,2" }), "a=x%20y%2Fz&b=1,2");
});

await check("no GPS, nothing saved: Scheveningen", async () => {
  const d = assertPayload(await handleGetForecast({}, memoryStorage(), phoneFetch), "no-gps");
  assert.equal(d.spotId, "scheveningen");
  assert.equal(d.km, null);
});

const hague = { lat: 52.08, lon: 4.31 };
const saved = memoryStorage({
  savedSpots: JSON.stringify(["coxos", "zandvoort", "famara"]),
  customSpots: JSON.stringify([{ id: "custom-1", name: "Secret reef", lat: 52.2, lon: 4.38, facing: 300 }]),
});

await check("GPS in The Hague with saved spots: nearest first, own spots by distance", async () => {
  const d = assertPayload(await handleGetForecast(hague, saved, phoneFetch), "hague");
  assert.equal(d.spotId, "scheveningen");
  assert.equal(d.index, 0);
  assert.deepEqual(d.list.map((x) => x[0]), ["scheveningen", "custom-1", "zandvoort", "coxos", "famara"]);
  assert.ok(d.km <= 10, `km ${d.km}`);
});

await check("switching to a saved spot (Coxos)", async () => {
  const d = assertPayload(await handleGetForecast({ ...hague, spotId: "coxos" }, saved, phoneFetch), "coxos");
  assert.equal(d.spot, "Coxos");
  assert.equal(d.index, 3);
});

await check("switching to an own pin", async () => {
  const d = assertPayload(await handleGetForecast({ ...hague, spotId: "custom-1" }, saved, phoneFetch), "pin");
  assert.equal(d.spot, "Secret reef");
});

await check("unknown spotId falls back to the nearest spot", async () => {
  const d = assertPayload(await handleGetForecast({ ...hague, spotId: "gone" }, saved, phoneFetch), "unknown");
  assert.equal(d.index, 0);
});

await check("broken settings storage gives a readable error, not a crash", async () => {
  const r = await handleGetForecast(hague, { getItem: () => { throw new Error("storage down"); } }, phoneFetch);
  assert.equal(r.ok, false);
  assert.match(r.error, /^spots: storage down/);
});

await check("network failure gives a labelled error", async () => {
  const r = await handleGetForecast(hague, memoryStorage(), async () => { throw new Error("offline"); });
  assert.equal(r.ok, false);
  assert.match(r.error, /^(waves|wind) fetch: offline/);
});

if (!quick) {
  await check(`every catalogue spot (${SPOTS.length}), GPS at the spot`, async () => {
    const bad = [];
    for (const s of SPOTS) {
      const r = await handleGetForecast({ lat: s.lat, lon: s.lon }, memoryStorage(), phoneFetch);
      try {
        const d = assertPayload(r, s.id);
        assert.equal(d.spotId, s.id, `nearest to ${s.id} is ${d.spotId}`);
      } catch (e) {
        bad.push(e.message);
      }
      await sleep(120);
    }
    assert.equal(bad.length, 0, bad.join("; "));
  });
}

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
