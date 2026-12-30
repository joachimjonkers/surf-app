// The phone side's request handling, kept free of Zepp globals so it can be tested in Node
// (tools/e2e-phone.mjs) with a fetch that behaves like the real Zepp phone app.
//
// The watch asks: this.request({ method: "GET_FORECAST", params: { lat, lon, ageMin, spotId } }),
// with its last GPS fix and how old that is. An old fix is checked against a rough location
// (locate.js); data.loc says which location was used.
// The answer is the forecast for spotId (or the first spot of the list) plus the list itself:
// the nearest spot first, then the user's own spots from the settings page, by distance.
import { SAVED_KEY, CUSTOM_KEY, parseList, spotList } from "../shared/spotlist.js";
import { buildForecast } from "./forecast.js";
import { VERSION } from "../shared/version.js";
import { resolveLocation, phoneOffsetSec } from "./locate.js";

export const MARINE_URL = "https://marine-api.open-meteo.com/v1/marine";
export const WEATHER_URL = "https://api.open-meteo.com/v1/forecast";

// Build the query string WITHOUT percent-encoding safe characters: the Zepp phone app encodes
// the URL again, so "," sent as "%2C" arrives as "%252C" and Open-Meteo rejects the variable
// list ("Cannot initialize SurfacePressureAndHeightVariable ..."). The simulator does not do
// this, so the bug only showed on a real phone. Only unsafe characters are encoded.
export function query(params) {
  return Object.keys(params)
    .map((k) => `${k}=${String(params[k]).replace(/[^A-Za-z0-9,._~-]/g, (c) => encodeURIComponent(c))}`)
    .join("&");
}

const errText = (e) => (e && e.message ? e.message : String(e));

// fetchFn is the Zepp side-service fetch: ({ url, method }) => Promise<{ status, body }>.
// label says which call failed, so the watch can show a useful error.
async function getJson(fetchFn, label, url) {
  let response;
  try {
    response = await fetchFn({ url, method: "GET" });
  } catch (e) {
    throw new Error(`${label} fetch: ${errText(e)}`);
  }
  let body = response && response.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch (e) {
      throw new Error(`${label} HTTP ${response.status}: ${body.slice(0, 60)}`);
    }
  }
  // Open-Meteo answers errors (bad request, rate limit) with { error: true, reason }.
  if (!body || body.error) {
    throw new Error(`${label}: ${(body && body.reason) || `HTTP ${response && response.status}, empty body`}`);
  }
  return body;
}

export function forecastUrls(spot) {
  // 4 days so the third day's evening tide turn is still in range.
  const base = { latitude: spot.lat, longitude: spot.lon, timezone: "auto", forecast_days: 4 };
  return {
    waves: `${MARINE_URL}?${query({ ...base, hourly: "wave_height,wave_period,wave_direction,sea_level_height_msl" })}`,
    wind: `${WEATHER_URL}?${query({
      ...base,
      hourly: "wind_speed_10m,wind_direction_10m,wind_gusts_10m",
      daily: "sunrise,sunset",
      wind_speed_unit: "kmh",
    })}`,
  };
}

async function fetchForecast(fetchFn, spot, nowMs) {
  const urls = forecastUrls(spot);
  const [marine, wx] = await Promise.all([
    getJson(fetchFn, "waves", urls.waves),
    getJson(fetchFn, "wind", urls.wind),
  ]);
  try {
    return buildForecast(marine, wx, spot, nowMs);
  } catch (e) {
    throw new Error(`build ${spot.id}: ${errText(e)}`);
  }
}

// storage: { getItem(key) } (settings.settingsStorage on the phone).
// Resolves to { ok: true, data } or { ok: false, error } — never rejects.
export async function handleGetForecast(params, storage, fetchFn, nowMs = Date.now(), offsetSec = phoneOffsetSec(nowMs)) {
  params = params || {};
  const loc = await resolveLocation(params, fetchFn, nowMs, offsetSec);
  let list, index, spot;
  try {
    list = spotList(parseList(storage.getItem(SAVED_KEY)), parseList(storage.getItem(CUSTOM_KEY)), loc);
    index = Math.max(0, list.findIndex((s) => s.id === params.spotId));
    spot = list[index];
  } catch (e) {
    return { ok: false, error: `spots: ${errText(e)}`.slice(0, 140) };
  }
  try {
    const data = await fetchForecast(fetchFn, spot, nowMs);
    data.spotId = spot.id;
    data.index = index;
    data.app = VERSION;
    data.loc = loc;
    data.ltz = offsetSec; // where the user is, for the "updated" time; data.tz is the spot's
    data.list = list.map((s) => [s.id, s.name]);
    return { ok: true, data };
  } catch (e) {
    return { ok: false, error: errText(e).slice(0, 140) };
  }
}
