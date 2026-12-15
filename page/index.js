import * as hmUI from "@zos/ui";
import { log as Logger } from "@zos/utils";
import { Geolocation } from "@zos/sensor";
import { localStorage } from "@zos/storage";
import { BasePage } from "@zeppos/zml/base-page";
import {
  SPOT_TEXT,
  WAVE_TEXT,
  WAVE_SUB_TEXT,
  SWELL_TEXT,
  WIND_TEXT,
  STATUS_TEXT,
  REFRESH_BUTTON,
} from "zosLoader:./index.[pf].layout.js";

const logger = Logger.getLogger("surf");

const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
const compass = (deg) => COMPASS[Math.round(deg / 45) % 8];
const round1 = (n) => Math.round(n * 10) / 10;

// Last GPS fix, cached so the app opens on the nearest spot without waiting for GPS.
const LOC_KEY = "lastLocation";
// Refetch when a new fix is this far from the location the forecast was made for.
const MOVED_KM = 5;

function readCachedLocation() {
  try {
    const raw = localStorage.getItem(LOC_KEY, "");
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function dmsToDecimal(v) {
  if (typeof v === "number") return v;
  if (!v || typeof v.degrees !== "number") return null;
  const abs = v.degrees + (v.minutes || 0) / 60 + (v.seconds || 0) / 3600;
  return v.direction === "S" || v.direction === "W" ? -abs : abs;
}

// Rough distance, good enough to decide "did we move".
function approxKm(a, b) {
  const dLat = (b.lat - a.lat) * 111;
  const dLon = (b.lon - a.lon) * 111 * Math.cos((a.lat * Math.PI) / 180);
  return Math.sqrt(dLat * dLat + dLon * dLon);
}

Page(
  BasePage({
    state: {
      widgets: {},
      location: null, // location the shown forecast was requested for
      geo: null,
      onGeo: null,
    },

    build() {
      const w = this.state.widgets;
      w.spot = hmUI.createWidget(hmUI.widget.TEXT, { ...SPOT_TEXT, text: "Surf" });
      w.wave = hmUI.createWidget(hmUI.widget.TEXT, { ...WAVE_TEXT, text: "--" });
      w.waveSub = hmUI.createWidget(hmUI.widget.TEXT, { ...WAVE_SUB_TEXT, text: "" });
      w.swell = hmUI.createWidget(hmUI.widget.TEXT, { ...SWELL_TEXT, text: "" });
      w.wind = hmUI.createWidget(hmUI.widget.TEXT, { ...WIND_TEXT, text: "" });
      w.status = hmUI.createWidget(hmUI.widget.TEXT, { ...STATUS_TEXT, text: "Loading..." });
      hmUI.createWidget(hmUI.widget.BUTTON, {
        ...REFRESH_BUTTON,
        click_func: () => this.loadForecast(),
      });

      this.state.location = readCachedLocation();
      this.loadForecast();
      this.startGps();
    },

    // One fix per app launch: update the cache, refetch if we moved, then stop GPS.
    startGps() {
      const geo = new Geolocation();
      const onGeo = () => {
        if (this.state.geo !== geo || geo.getStatus() !== "A") return;
        // Read DMS and apply the N/S/E/W letter ourselves, so the sign of a west
        // longitude never depends on how the firmware formats decimal degrees.
        const lat = dmsToDecimal(geo.getLatitude({ format: "DMS" }));
        const lon = dmsToDecimal(geo.getLongitude({ format: "DMS" }));
        if (lat == null || lon == null) return;
        const fix = { lat, lon };
        logger.log("gps fix", lat, lon);
        localStorage.setItem(LOC_KEY, JSON.stringify(fix));
        const prev = this.state.location;
        this.state.location = fix;
        // Ignore further callbacks now, and stop the sensor outside its own callback:
        // the app hung in the simulator after a stop() from inside the callback.
        this.state.geo = null;
        setTimeout(() => {
          geo.offChange(onGeo);
          geo.stop();
          if (!prev || approxKm(prev, fix) > MOVED_KM) this.loadForecast();
        }, 0);
      };
      this.state.geo = geo;
      this.state.onGeo = onGeo;
      geo.onChange(onGeo);
      geo.start();
    },

    // Only needed when the page closes before a fix arrived.
    stopGps() {
      const { geo, onGeo } = this.state;
      if (!geo) return;
      this.state.geo = null;
      geo.offChange(onGeo);
      geo.stop();
    },

    onDestroy() {
      this.stopGps();
    },

    loadForecast(attempt = 1) {
      const w = this.state.widgets;
      w.status.setProperty(hmUI.prop.TEXT, "Loading...");

      const loc = this.state.location;
      this.request({
        method: "GET_FORECAST",
        params: loc ? { lat: loc.lat, lon: loc.lon } : {},
      })
        .then((res) => {
          if (!res || !res.ok) {
            logger.log("forecast error", res && res.error);
            w.status.setProperty(hmUI.prop.TEXT, "No data from phone");
            return;
          }
          this.render(res.data);
        })
        .catch((e) => {
          logger.log("request failed", e);
          // Right after launch the BLE link to the phone may not be up yet
          // ("ble disconnect"), so retry a couple of times before giving up.
          if (attempt < 3) {
            setTimeout(() => this.loadForecast(attempt + 1), 1500);
            return;
          }
          w.status.setProperty(hmUI.prop.TEXT, "Phone not reachable");
        });
    },

    render(d) {
      const w = this.state.widgets;
      w.spot.setProperty(
        hmUI.prop.TEXT,
        d.distanceKm == null ? d.spot : `${d.spot} - ${d.distanceKm} km`
      );
      w.wave.setProperty(hmUI.prop.TEXT, `${round1(d.waveHeight)} m`);
      w.waveSub.setProperty(
        hmUI.prop.TEXT,
        `${Math.round(d.wavePeriod)} s  ${compass(d.waveDir)}`
      );
      w.swell.setProperty(
        hmUI.prop.TEXT,
        `Swell ${round1(d.swellHeight)} m | ${Math.round(d.swellPeriod)} s ${compass(d.swellDir)}`
      );
      w.wind.setProperty(
        hmUI.prop.TEXT,
        `Wind ${Math.round(d.windSpeed)}-${Math.round(d.windGust)} kn ${compass(d.windDir)}`
      );
      w.status.setProperty(hmUI.prop.TEXT, `Updated ${d.time.slice(11, 16)}`);
    },
  })
);
