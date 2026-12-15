import { BaseSideService } from "@zeppos/zml/base-side";
import { SPOTS } from "../shared/spots";
import { nearestSpots, isValidLocation } from "../shared/geo";
import { buildForecast } from "./forecast";

// Runs on the phone (inside the Zepp app), which has internet access.
// The watch asks for data with this.request({ method: "GET_FORECAST", params: { lat, lon } }).
// With a location it forecasts the nearest catalogue spot, otherwise the default spot.

// Used until the watch has had a GPS fix.
const DEFAULT_SPOT_ID = "scheveningen";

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
        const loc = req.params;
        const spot = isValidLocation(loc)
          ? nearestSpots(SPOTS, loc.lat, loc.lon, 1)[0]
          : SPOTS.find((s) => s.id === DEFAULT_SPOT_ID);
        fetchForecast(spot)
          .then((data) => res(null, { ok: true, data }))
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
