#!/usr/bin/env node
// End-to-end test of the phone side (app-side/service.js) against live Open-Meteo, with a
// fetch that behaves like the REAL Zepp phone app instead of the simulator:
//   - it percent-encodes the URL again before sending it (the cause of the 2026-12-15 bug:
//     "," sent as "%2C" arrived as "%252C" and Open-Meteo rejected the request), and
//   - it hands the body back as a string.
// Then it checks the payload the watch would receive, for every catalogue spot and for the
// spot-list scenarios (no GPS, saved spots, own pins, switching, unknown spot).
//
// Usage: node tools/e2e-phone.mjs            (all spots + scenarios, ~2 minutes)
//        node tools/e2e-phone.mjs --quick    (scenarios only)
import assert from "node:assert/strict";
import { SPOTS } from "../shared/spots.js";
import { handleGetForecast, forecastUrls, query } from "../app-side/service.js";
import { IP_URL, ipLocation, resolveLocation } from "../app-side/locate.js";
import { viewDays } from "../shared/view.js";
import { buildForecast, dayWindow } from "../app-side/forecast.js";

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
    await handleGetForecast({ lat: 52.08, lon: 4.27, ageMin: 0 }, memoryStorage(), phoneFetch), "cache"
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

  // The bar scale follows the days on screen, not the hidden fourth day.
  const big = JSON.parse(JSON.stringify(a));
  big.days[3].w[0] = 90;
  assert.equal(viewDays(big, a.at).maxWave, viewDays(a, a.at).maxWave);

  // Three days later one day is left; after four nothing (the watch then asks for the phone).
  assert.equal(viewDays(a, at(3, 12)).days.length, 1);
  assert.equal(viewDays(a, at(3, 12) + 24 * H).days.length, 0);
});

await check("updated time is in the user's time zone, NOW and TODAY in the spot's", async () => {
  // In Belgium (UTC+1), looking at Fuerteventura (UTC+0).
  const r = await handleGetForecast(
    { lat: 51.21, lon: 4.43, ageMin: 0, spotId: "famara" },
    memoryStorage({ savedSpots: JSON.stringify(["famara"]) }), phoneFetch, Date.now(), 3600
  );
  const d = assertPayload(r, "famara");
  assert.equal(d.ltz, 3600);
  const at = Date.parse(`${d.days[0].date}T12:20:00Z`);
  const here = { ...d, at, tz: 0 };
  const v = viewDays(here, at);
  assert.equal(v.updated, "13:20");
  assert.equal(v.days[0].h[v.days[0].nowCol], 12 - ((12 - v.days[0].h0) % v.days[0].step));
  assert.equal(viewDays({ ...here, ltz: undefined }, at).updated, "12:20"); // cached by an older version
  // Past midnight at home, still the same day at the spot.
  assert.match(viewDays(here, at + 11 * 3600e3).updated, /^\d+ [A-Z]{3} 13:20$/);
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

await check("polar night, midnight sun, very short and very long days", async () => {
  const D = "2026-12-30", N = "2026-12-31";
  const win = (a, b) => dayWindow(a, b);
  assert.deepEqual(win(`${D}T00:00`, `${D}T00:00`), { first: 9, last: 15, sun: "POLAR NIGHT", label: "DAYTIME" });
  assert.equal(win(`${D}T00:00`, `${N}T00:00`).sun, "MIDNIGHT SUN");
  const short = win(`${D}T11:40`, `${D}T12:50`); // the first sunrise after polar night
  assert.equal(short.last - short.first + 1, 5);
  assert.ok(short.first <= 11 && short.last >= 12);
  assert.equal(win(`${D}T01:20`, `${N}T00:40`).last, 23); // sun sets after midnight
  assert.deepEqual([win(`${D}T08:54`, `${D}T16:32`).first, win(`${D}T08:54`, `${D}T16:32`).last], [9, 16]);
  // Whole payloads, for the watch's limits (columns, tide, size).
  const spot = { ...SPOTS.find((s) => s.id === "unstad"), distanceKm: 1 };
  const [marine, wx] = await Promise.all(
    Object.values(forecastUrls(spot)).map(async (url) => JSON.parse((await phoneFetch({ url, method: "GET" })).body))
  );
  for (const [rise, set, next] of [["00:00", "00:00", 0], ["00:00", "00:00", 1], ["11:40", "12:50", 0], ["01:20", "00:40", 1]]) {
    const w = JSON.parse(JSON.stringify(wx));
    const plus = (d) => new Date(Date.parse(`${d}T00:00:00Z`) + next * 86400e3).toISOString().slice(0, 10);
    w.daily.sunrise = w.daily.time.map((d) => `${d}T${rise}`);
    w.daily.sunset = w.daily.time.map((d) => `${plus(d)}T${set}`);
    const data = buildForecast(marine, w, spot, Date.now());
    assertPayload({ ok: true, data: { ...data, spotId: "x", index: 0, list: [["x", "x"]] } }, `${rise}-${set}+${next}`);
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

// Open-Meteo for real, the IP lookup faked. ip: { lat, lon, offset } or null (lookup down).
const ipFetch = (ip, calls = []) => async (opts) => {
  if (opts.url !== IP_URL) return phoneFetch(opts);
  calls.push(opts.url);
  if (!ip) throw new Error("lookup down");
  const body = { success: true, latitude: ip.lat, longitude: ip.lon, timezone: { offset: ip.offset } };
  return { status: 200, body: JSON.stringify(body) };
};
const CET = 3600;
const antwerp = { lat: 51.21, lon: 4.435, offset: CET };
const fuerteventura = { lat: 28.7, lon: -13.93 };

await check("no GPS, no lookup, nothing saved: Scheveningen", async () => {
  const d = assertPayload(await handleGetForecast({}, memoryStorage(), ipFetch(null)), "no-gps");
  assert.equal(d.spotId, "scheveningen");
  assert.equal(d.km, null);
});

const hague = { lat: 52.08, lon: 4.31, ageMin: 5 };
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

// ---------- rough location (app-side/locate.js) ----------

await check("back home with an old fix from Fuerteventura: rough location wins", async () => {
  for (const ageMin of [13 * 60, 13 * 24 * 60, undefined, -5]) {
    const r = await handleGetForecast(
      { ...fuerteventura, ageMin }, memoryStorage(), ipFetch(antwerp), Date.now(), CET
    );
    const d = assertPayload(r, `age ${ageMin}`);
    assert.equal(d.spotId, "zoutelande");
    assert.equal(d.loc.src, "ip");
  }
});

await check("recent fix: used as is, no lookup", async () => {
  const calls = [];
  const loc = await resolveLocation({ ...fuerteventura, ageMin: 60 }, ipFetch(antwerp, calls), Date.now(), CET);
  assert.deepEqual(loc, { ...fuerteventura, src: "gps" });
  assert.equal(calls.length, 0);
});

await check("old fix in the same area as the rough location: keep the precise fix", async () => {
  const loc = await resolveLocation({ lat: 51.35, lon: 3.28, ageMin: 5000 }, ipFetch(antwerp), Date.now(), CET);
  assert.deepEqual(loc, { lat: 51.35, lon: 3.28, src: "gps" });
});

await check("no fix at all: rough location", async () => {
  assert.equal((await resolveLocation({}, ipFetch(antwerp), Date.now(), CET)).src, "ip");
});

await check("roaming in the Canaries, address in Belgium: time zone differs, lookup ignored", async () => {
  const old = { ...fuerteventura, ageMin: 5000 };
  assert.deepEqual(await resolveLocation(old, ipFetch(antwerp), Date.now(), 0), { ...fuerteventura, src: "old" });
  assert.equal(await resolveLocation({}, ipFetch(antwerp), Date.now(), 0), null);
});

await check("lookup down or answering nonsense: old fix, marked as old", async () => {
  const old = { ...fuerteventura, ageMin: 5000 };
  const bodies = ["<html>", '{"success":false}', "null", '{"success":true}'];
  const fetches = [ipFetch(null), ...bodies.map((body) => async () => ({ status: 200, body }))];
  for (const f of fetches) assert.equal((await resolveLocation(old, f, Date.now(), CET)).src, "old");
});

await check("lookup that never answers does not block the forecast", async () => {
  const t = Date.now();
  assert.equal(await ipLocation(() => new Promise(() => {}), t, CET), null);
  assert.ok(Date.now() - t < 6000);
});

await check("live lookup answers through the phone's URL encoding", async () => {
  assert.equal(phoneRewrite(IP_URL), IP_URL);
  const { body } = await phoneFetch({ url: IP_URL, method: "GET" });
  const b = JSON.parse(body);
  assert.ok(b.success && Number.isFinite(b.latitude) && Number.isInteger(b.timezone.offset), body);
});

if (!quick) {
  await check(`every catalogue spot (${SPOTS.length}), GPS at the spot`, async () => {
    const bad = [];
    for (const s of SPOTS) {
      const r = await handleGetForecast({ lat: s.lat, lon: s.lon, ageMin: 0 }, memoryStorage(), phoneFetch);
      try {
        const d = assertPayload(r, s.id);
        assert.equal(d.spotId, s.id, `nearest to ${s.id} is ${d.spotId}`);
      } catch (e) {
        bad.push(e.message);
      }
      await sleep(220); // two calls per spot, at most 600 a minute
    }
    assert.equal(bad.length, 0, bad.join("; "));
  });
}

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
