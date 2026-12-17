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
import { buildForecast } from "../app-side/forecast.js";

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
    const n = day.w.length; // hours
    const cols = Math.ceil(n / day.step);
    assert.ok(cols >= 5 && cols <= 11, `${label}: ${cols} columns`);
    assert.ok(day.tide.every(Number.isFinite), `${label}: tide gaps`);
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
  const first = day0.h0;

  // In daylight: highlight, NOW values and tide marker all belong to the clock hour, from the
  // first to the last minute of it (17:40 is 17, not 18).
  for (const i of [0, 1, day0.w.length - 1]) {
    for (const minutes of [0, 3, 40, 59]) {
      const { days: [t] } = viewDays(a, at(0, first + i + minutes / 60));
      const col = Math.floor(i / day0.step);
      assert.equal(t.nowCol, col, `${first + i}:${minutes} column`);
      assert.ok(t.nowF * t.h.length >= col && t.nowF * t.h.length < col + 1, "tide marker above the band");
      assert.equal(t.hero.label, "NOW");
      assert.equal(t.hero.wind, String(day0.k[i]));
    }
  }

  // Before sunrise: no highlight, hero = first hour, labelled with its time. Same after sunset.
  let v = viewDays(a, at(0, 3));
  assert.equal(v.days[0].nowCol, -1);
  assert.equal(v.days[0].nowF, null);
  assert.equal(v.days[0].hero.label, `${String(first).padStart(2, "0")}:00`);
  assert.equal(viewDays(a, at(0, 23.5)).days[0].nowCol, -1);

  // Next day, no phone: tomorrow becomes TODAY, three days still shown, update date in the label.
  v = viewDays(a, at(1, a.days[1].h0 + 2 * a.days[1].step + 0.1));
  assert.equal(v.days.length, 3);
  assert.equal(v.days[0].date, a.days[1].date);
  assert.ok(v.days[0].title.startsWith("TODAY"), v.days[0].title);
  assert.equal(v.days[0].nowCol, 2);
  assert.equal(v.days[1].hero.label, "DAYLIGHT");
  assert.ok(/^\d+ [A-Z]{3} \d\d:\d\d$/.test(v.updated), `updated label ${v.updated}`);
  assert.equal(viewDays(a, a.at).updated, spotClock(a.at, a.tz).hhmm);

  // The bar scale follows the days on screen, not the hidden fourth day.
  const big = JSON.parse(JSON.stringify(a));
  big.days[3].w[0] = 90;
  assert.equal(viewDays(big, a.at).maxWave, viewDays(a, a.at).maxWave);

  // Three days later one day is left; after four nothing (the watch then asks for the phone).
  assert.equal(viewDays(a, at(3, 12)).days.length, 1);
  assert.equal(viewDays(a, at(3, 12) + 24 * H).days.length, 0);
});

// Real data with a made-up sunrise and sunset, to test every season now.
await check("long and short days: column count, exact NOW hour, payload size", async () => {
  const spot = { ...SPOTS.find((s) => s.id === "flag-beach"), distanceKm: 10 };
  const [marine, wx] = await Promise.all(
    Object.values(forecastUrls(spot)).map(async (url) => JSON.parse((await phoneFetch({ url, method: "GET" })).body))
  );
  // [sunrise, sunset, hours per column, columns]
  for (const [rise, set, step, cols] of [
    ["08:48", "16:23", 1, 8], // Texel, December
    ["07:41", "18:01", 1, 11], // Fuerteventura, December: was 2-hour columns, NOW an hour off
    ["05:17", "22:06", 2, 9], // Texel, June
    ["05:40", "22:10", 2, 9], // last column runs to midnight
  ]) {
    const w = JSON.parse(JSON.stringify(wx));
    w.daily.sunrise = w.daily.time.map((d) => `${d}T${rise}`);
    w.daily.sunset = w.daily.time.map((d) => `${d}T${set}`);
    const tz = w.utc_offset_seconds;
    const at = (hour) => Date.parse(`${w.daily.time[0]}T00:00:00Z`) - tz * 1000 + hour * 3600e3;
    const data = buildForecast(marine, w, spot, at(17.05));
    const label = `${rise}-${set}`;
    assert.ok(JSON.stringify(data).length < 4000, `${label}: ${JSON.stringify(data).length} bytes`);
    assert.ok(data.days.every((day) => day.tide.every(Number.isFinite)), `${label}: tide gaps`);
    for (const hour of [17.05, 17.67]) {
      const t = viewDays(data, at(hour)).days[0];
      if (set < "17") { assert.equal(t.nowCol, -1, label); continue; }
      assert.equal(t.step, step, `${label}: step`);
      assert.equal(t.h.length, cols, `${label}: columns`);
      assert.ok(t.h[t.nowCol] <= 17 && t.h[t.nowCol] + step > 17, `${label}: column ${t.h[t.nowCol]}`);
      assert.equal(t.hero.wind, String(Math.round(wx.hourly.wind_speed_10m[17])), `${label}: NOW wind`);
    }
  }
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
