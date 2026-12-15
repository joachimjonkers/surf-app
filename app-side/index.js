import { BaseSideService } from "@zeppos/zml/base-side";
import { SAVED_KEY, CUSTOM_KEY, parseList, spotList } from "../shared/spotlist";
import { buildForecast } from "./forecast";

// Runs on the phone (inside the Zepp app), which has internet access.
// The watch asks: this.request({ method: "GET_FORECAST", params: { lat, lon, spotId } }).
// The answer is the forecast for spotId (or the first spot of the list) plus the list itself:
// the nearest spot first, then the user's own spots from the settings page, by distance.

const MARINE_URL = "https://marine-api.open-meteo.com/v1/marine";
const WEATHER_URL = "https://api.open-meteo.com/v1/forecast";

function query(params) {
  return Object.keys(params)
    .map((k) => `${k}=${encodeURIComponent(params[k])}`)
    .join("&");
}

async function getJson(url) {
  const response = await fetch({ url, method: "GET" });
  const body =
    typeof response.body === "string" ? JSON.parse(response.body) : response.body;
  // Open-Meteo answers errors (bad request, rate limit) with { error: true, reason }.
  if (!body || body.error) {
    throw new Error((body && body.reason) || `HTTP ${response.status}`);
  }
  return body;
}

async function fetchForecast(spot) {
  // 4 days so the third day's evening tide turn is still in range.
  const base = { latitude: spot.lat, longitude: spot.lon, timezone: "auto", forecast_days: 4 };

  const [marine, wx] = await Promise.all([
    getJson(
      `${MARINE_URL}?${query({
        ...base,
        hourly: "wave_height,wave_period,wave_direction,sea_level_height_msl",
      })}`
    ),
    getJson(
      `${WEATHER_URL}?${query({
        ...base,
        hourly: "wind_speed_10m,wind_direction_10m,wind_gusts_10m",
        daily: "sunrise,sunset",
        wind_speed_unit: "kn",
      })}`
    ),
  ]);

  return buildForecast(marine, wx, spot, Date.now());
}

AppSideService(
  BaseSideService({
    onInit() {},

    onRequest(req, res) {
      if (req.method === "GET_FORECAST") {
        const params = req.params || {};
        const store = settings.settingsStorage;
        const list = spotList(
          parseList(store.getItem(SAVED_KEY)),
          parseList(store.getItem(CUSTOM_KEY)),
          params
        );
        const index = Math.max(0, list.findIndex((s) => s.id === params.spotId));
        const spot = list[index];
        fetchForecast(spot)
          .then((data) => {
            data.spotId = spot.id;
            data.index = index;
            data.list = list.map((s) => [s.id, s.name]);
            res(null, { ok: true, data });
          })
          .catch((e) => {
            console.log("forecast fetch failed", e);
            res(null, { ok: false, error: String(e) });
          });
      }
    },

    onRun() {},

    onDestroy() {},
  })
);
