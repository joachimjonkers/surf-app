import * as hmUI from "@zos/ui";
import { log as Logger } from "@zos/utils";
import { Geolocation } from "@zos/sensor";
import { localStorage } from "@zos/storage";
import { setScrollMode, SCROLL_MODE_SWIPER } from "@zos/page";
import { setPageBrightTime, pauseDropWristScreenOff } from "@zos/display";
import {
  onKey, offKey, KEY_UP, KEY_DOWN, KEY_EVENT_CLICK,
  onGesture, offGesture, GESTURE_LEFT, GESTURE_RIGHT,
} from "@zos/interaction";
import { BasePage } from "@zeppos/zml/base-page";
import { viewDays, PAYLOAD_VERSION } from "../shared/view.js";
import { isFreshFix } from "../shared/geo.js";
import { VERSION } from "../shared/version.js";

// Chart screen (docs/mockups/chart-v1.png): one 480x480 page per day, swipe up/down.
// Swipe left/right (or the up/down buttons, or a tap on the spot name) to switch between spots:
// the nearest spot first, then the user's own spots from the phone settings page, by distance.
// The phone side sends the forecast (see app-side/forecast.js); the watch decides what "now" is
// (shared/view.js), so a cached forecast keeps working without the phone: at the beach the
// highlighted hour, the NOW values and "TODAY" still follow the clock.

const logger = Logger.getLogger("surf");

const SCREEN = 480;
const C = {
  muted: 0x8a9aa5,
  dim: 0x4a5860,
  text: 0xe6eef2,
  title: 0xcfd8dc,
  white: 0xffffff,
  accent: 0x3fc1e8,
  divider: 0x1d262b,
  nowBand: 0x1f4656, // current-hour column: clearly lighter than the black background
  footer: 0xb8c4cc, // daylight hours and "updated": must stay readable
  tideLine: 0x5fb8dc,
  tideFill: 0x0b2532,
  tideDot: 0x7fd3f5,
  tideDim: 0x5a95ad,
  dotOff: 0x33424a,
  cls: [0x3ddc84, 0xf5b83d, 0xff5a4f], // offshore, cross-shore, onshore
};
const CLASS_WORD = ["offshore", "cross-shore", "onshore"];
const periodColor = (p) => (p < 6 ? 0x5f8ea0 : p < 9 ? 0x3fc1e8 : p < 12 ? 0x2b8cff : 0x7a5cff);

// Chart geometry. The round screen is widest around the middle, so the column grid
// (tide, bars, hours, wind) sits between y 168 and 383. x 46..434 is the widest that keeps
// the bottom corners of the current-hour band inside the circle in the first and last column.
const X0 = 46;
const X1 = 434;
const T_TOP = 176; // tide band
const T_BOT = 216;
const BASE = 306; // bottom of the wave bars
const BAR_MAX = 42;
const BAND_TOP = 240; // current-hour band: from just below the "< HIGH 06:12" labels...
const BAND_BOT = BASE + 77; // ...to below the wind number
// Spot name: the circle is only this wide at the top of the letters; longer names scroll.
const NAME_W = 224;

// Last GPS fix and forecasts, cached so the app opens (and switches spots) instantly.
const LOC_KEY = "lastLocation";
const DATA_KEY = "lastForecast"; // the nearest spot, shown on launch
const spotKey = (id) => `fc:${id}`; // per spot, for switching
// Refetch when a new fix is this far from the location the forecast was made for.
const MOVED_KM = 5;
// Keep the screen on a bit longer than the system default while the app is open,
// enough to read the chart. Zepp OS resets it when the page closes. Lowering the wrist
// also turns the screen off, so that is paused for the same time.
const BRIGHT_MS = 15000;

function keepScreenOn() {
  const a = setPageBrightTime({ brightTime: BRIGHT_MS });
  logger.log("screen on", BRIGHT_MS, "brightTime result", a);
}

// Called once the first screen is drawn: in the simulator (2.1.3) this call breaks the
// drawing that follows it, so it must not run before or during render().
function pauseWristDrop() {
  try {
    logger.log("dropWrist result", pauseDropWristScreenOff({ duration: BRIGHT_MS }));
  } catch (e) {
    logger.log("dropWrist failed", e);
  }
}

function readJson(key) {
  try {
    const raw = localStorage.getItem(key, "");
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

// A cached forecast, unless it was written by an app version with another payload shape.
function readForecast(key) {
  const d = readJson(key);
  return d && d.v === PAYLOAD_VERSION && d.days ? d : null;
}

// Age of a GPS fix in minutes; undefined for fixes saved before the time was stored.
const fixAge = (loc) => (loc && loc.at ? Math.round((Date.now() - loc.at) / 60000) : undefined);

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

const textWidth = (str, size) =>
  hmUI.getTextLayout(str, { text_size: size, text_width: SCREEN }).width;

Page(
  BasePage({
    state: {
      ui: [], // every widget currently on screen, so a redraw can remove them
      location: null, // last GPS fix: { lat, lon, at }
      pages: 0, // pages the vertical swiper is set up for
      phoneOld: false, // the phone answered with another app version (see shared/version.js)
      req: 0, // number of the latest forecast request; answers to older ones are dropped
      sentFix: null, // the fix that request was sent with, if it was recent
      data: null,
      spotId: null, // spot asked for; null = the first of the list (nearest)
      status: "", // status line text from the last refresh ("" = all fine)
      viewKey: "", // today's date + current column, to redraw when the hour moves on
      tick: null,
      list: [], // [[id, name], ...] from the last answer
      geo: null,
      onGeo: null,
    },

    build() {
      keepScreenOn();
      this.state.location = readJson(LOC_KEY);
      const cached = readForecast(DATA_KEY);
      if (cached) this.render(cached, "");
      else this.message("Loading...");
      this.loadForecast();
      this.startGps();
      this.onKeyHandler = (key, event) => {
        if (event !== KEY_EVENT_CLICK) return false;
        if (key === KEY_UP) return this.switchSpot(-1);
        if (key === KEY_DOWN) return this.switchSpot(1);
        return false;
      };
      onKey({ callback: this.onKeyHandler });
      onGesture({
        callback: (event) => this.onSwipe(event),
      });
      setTimeout(pauseWristDrop, 500);
      // Move the highlight (and NOW values) on when the hour changes while the app is open.
      this.state.tick = setInterval(() => {
        const d = this.state.data;
        if (d && this.keyFor(d) !== this.state.viewKey) this.render(d, this.state.status);
      }, 60000);
    },

    onDestroy() {
      this.stopGps();
      offKey();
      offGesture();
      if (this.state.tick) clearInterval(this.state.tick);
    },

    keyFor(data) {
      const v = viewDays(data, Date.now());
      const t = v.days[0];
      return t ? `${t.date}/${t.nowCol}/${t.hero && t.hero.label}` : "none";
    },

    // The spots are a carousel: swipe left for the next one, right for the previous one, around
    // both ends. Returning true skips the Zepp OS default (right = back, closes the app); with
    // only one spot there is nothing to switch, so then the default stays.
    onSwipe(event) {
      if (this.state.list.length < 2) return false;
      if (event === GESTURE_LEFT) return this.switchSpot(1);
      if (event === GESTURE_RIGHT) return this.switchSpot(-1);
      return false;
    },

    // Position in the spot list of the spot asked for, also while its forecast is still loading.
    spotIndex() {
      const id = this.state.spotId || (this.state.data && this.state.data.spotId);
      return Math.max(0, this.state.list.findIndex((s) => s[0] === id));
    },

    // Move through the spot list; returns true so the press or swipe has no other effect.
    switchSpot(step) {
      const list = this.state.list;
      if (list.length < 2) return true;
      const next = list[(this.spotIndex() + step + list.length) % list.length];
      this.state.spotId = next[0];
      const cached = readForecast(spotKey(next[0]));
      if (cached) this.render(cached, "LOADING");
      else this.message(`Loading ${next[1]}...`);
      this.loadForecast();
      return true;
    },

    // ---------- data ----------

    loadForecast(attempt = 1) {
      const req = ++this.state.req;
      const loc = this.state.location;
      const ageMin = fixAge(loc);
      this.state.sentFix = isFreshFix(ageMin) ? loc : null;
      const wanted = this.state.spotId;
      this.request({
        method: "GET_FORECAST",
        params: { ...(loc ? { lat: loc.lat, lon: loc.lon, ageMin } : {}), spotId: wanted },
      })
        .then((res) => {
          // A newer request (another spot, or a GPS fix) replaced this one.
          if (this.state.req !== req) return;
          if (!res || !res.ok) {
            logger.log("forecast error", res && res.error);
            this.failed("No data from phone", (res && res.error) || "empty answer");
            return;
          }
          const data = res.data;
          const json = JSON.stringify(data);
          localStorage.setItem(spotKey(data.spotId), json);
          if (data.index === 0) localStorage.setItem(DATA_KEY, json);
          this.state.list = data.list || [];
          this.state.phoneOld = data.app !== VERSION;
          this.render(data, "");
        })
        .catch((e) => {
          logger.log("request failed", e);
          if (this.state.req !== req) return;
          // Right after launch the BLE link to the phone may not be up yet
          // ("ble disconnect"), so retry a couple of times before giving up.
          if (attempt < 3) {
            setTimeout(() => {
              if (this.state.req === req) this.loadForecast(attempt + 1);
            }, 1500);
            return;
          }
          this.failed("OFFLINE", e && e.message ? e.message : String(e || ""));
        });
    },

    // Keep showing cached data when a refresh fails; the status line says why.
    // No phone in reach is normal at the beach: just "OFFLINE" next to the update time.
    failed(msg, detail) {
      const d = this.state.data;
      const short = msg === "OFFLINE" ? msg : `${msg}: ${String(detail || "").slice(0, 40)}`;
      if (d) this.render(d, short);
      else this.message(msg === "OFFLINE" ? "Phone not reachable" : msg, detail);
    },

    // One fix per app launch: update the cache, refetch if the forecast was asked for with an
    // old fix or another place, then stop GPS.
    startGps() {
      const geo = new Geolocation();
      const onGeo = () => {
        if (this.state.geo !== geo || geo.getStatus() !== "A") return;
        // Read DMS and apply the N/S/E/W letter ourselves, so the sign of a west
        // longitude never depends on how the firmware formats decimal degrees.
        const lat = dmsToDecimal(geo.getLatitude({ format: "DMS" }));
        const lon = dmsToDecimal(geo.getLongitude({ format: "DMS" }));
        if (lat == null || lon == null) return;
        const fix = { lat, lon, at: Date.now() };
        logger.log("gps fix", lat, lon);
        localStorage.setItem(LOC_KEY, JSON.stringify(fix));
        const { sentFix, data, location: prev } = this.state;
        const shown = (data && data.loc) || prev;
        this.state.location = fix;
        // Ignore further callbacks now, and stop the sensor outside its own callback:
        // the app hung in the simulator after a stop() from inside the callback.
        this.state.geo = null;
        setTimeout(() => {
          geo.offChange(onGeo);
          geo.stop();
          // new place: start again from the nearest spot
          if (!shown || approxKm(shown, fix) > MOVED_KM) this.state.spotId = null;
          if (!sentFix || approxKm(sentFix, fix) > MOVED_KM) this.loadForecast();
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

    // ---------- drawing helpers ----------

    add(type, props) {
      const w = hmUI.createWidget(type, props);
      this.state.ui.push(w);
      return w;
    },

    clear() {
      for (const w of this.state.ui) hmUI.deleteWidget(w);
      this.state.ui = [];
    },

    // Text placed by its baseline, like the SVG mockup. anchor: "center" | "left" | "right".
    text(x, baseline, str, size, color, anchor = "center", boxW = 200) {
      const left = anchor === "center" ? x - boxW / 2 : anchor === "right" ? x - boxW : x;
      return this.add(hmUI.widget.TEXT, {
        x: Math.round(left),
        y: Math.round(baseline - size),
        w: Math.round(boxW),
        h: Math.round(size * 1.3),
        text: str,
        text_size: size,
        color,
        align_h:
          anchor === "center"
            ? hmUI.align.CENTER_H
            : anchor === "right"
              ? hmUI.align.RIGHT
              : hmUI.align.LEFT,
        align_v: hmUI.align.CENTER_V,
      });
    },

    // Arrow image pointing where the wind blows TO, centred on (cx, cy).
    arrow(cx, cy, fromDeg, cls, size) {
      return this.add(hmUI.widget.IMG, {
        x: Math.round(cx - size / 2),
        y: Math.round(cy - size / 2),
        w: size,
        h: size,
        src: `arrow-${cls}-${size}.png`,
        angle: (fromDeg + 180) % 360,
        center_x: size / 2,
        center_y: size / 2,
      });
    },

    // "1.3" + small "m", centred on cx as one group. Returns the group's left edge.
    valueWithUnit(cx, baseline, value, unit, size, color, extraLeft = 0, unitSize = 22) {
      const vw = textWidth(value, size);
      const uw = textWidth(unit, unitSize);
      const total = extraLeft + vw + 3 + uw;
      const groupLeft = cx - total / 2;
      const start = groupLeft + extraLeft;
      this.text(start, baseline, value, size, color, "left", vw + 8);
      this.text(start + vw + 3, baseline, unit, unitSize, color, "left", uw + 8);
      return groupLeft;
    },

    // One page per day. Setting the scroll mode jumps back to the first page, so only do it when
    // the number of pages changes: a refresh or another spot then keeps the day on screen.
    setPages(count) {
      if (this.state.pages === count) return;
      this.state.pages = count;
      setScrollMode({ mode: SCROLL_MODE_SWIPER, options: { height: SCREEN, count } });
    },

    message(msg, detail) {
      this.clear();
      this.setPages(1);
      this.text(240, 220, msg, 28, C.muted, "center", 400);
      if (detail) {
        this.add(hmUI.widget.TEXT, {
          x: 70,
          y: 240,
          w: 340,
          h: 150,
          text: String(detail).slice(0, 140),
          text_size: 18,
          color: C.dim,
          align_h: hmUI.align.CENTER_H,
          align_v: hmUI.align.TOP,
          text_style: hmUI.text_style.WRAP,
        });
      }
    },

    // ---------- the chart screen ----------

    render(data, status) {
      this.state.data = data;
      this.state.status = status;
      this.state.viewKey = this.keyFor(data);
      // The order comes from the phone's latest answer. A cached forecast has the order from when
      // it was fetched, maybe on another trip, so it only counts right after launch.
      if (!this.state.list.length) this.state.list = data.list || [];
      const view = viewDays(data, Date.now());
      if (!view.days.length) {
        this.message("Forecast out of date", "Open the app with your phone nearby to update.");
        return;
      }
      this.clear();
      this.setPages(view.days.length);
      view.days.forEach((day, i) => this.drawDay(data, view, day, i, i * SCREEN, status));
      // Day indicator: one PAGE_INDICATOR for the whole swiper, so it stays in place on the
      // right edge (just outside the chart) while the days slide past.
      if (view.days.length > 1) {
        const DOT = 10;
        const GAP = 6;
        const h = view.days.length * DOT + (view.days.length - 1) * GAP;
        this.add(hmUI.widget.PAGE_INDICATOR, {
          x: 460,
          y: Math.round(240 - h / 2),
          w: DOT,
          h,
          horizontal: false,
          v_space: GAP,
          align_h: hmUI.align.CENTER_H,
          select_src: "dot-on.png",
          unselect_src: "dot-off.png",
        });
      }
    },

    drawDay(data, view, day, index, oy, status) {
      const n = day.h.length;
      const colW = (X1 - X0) / n;
      const cx = (k) => X0 + colW * (k + 0.5);
      const small = n > 8; // 9-11 columns: slightly smaller numbers

      // header
      // text_style NONE = scroll sideways when the text is wider than its box
      const name = this.add(hmUI.widget.TEXT, {
        x: 240 - NAME_W / 2,
        y: oy + 20,
        w: NAME_W,
        h: 36,
        text: data.spot,
        text_size: 26,
        color: C.muted,
        align_h: hmUI.align.CENTER_H,
        align_v: hmUI.align.CENTER_V,
        text_style: hmUI.text_style.NONE,
      });
      name.addEventListener(hmUI.event.CLICK_UP, () => this.switchSpot(1));
      const parts = [day.title];
      const rough = data.loc && data.loc.src === "ip"; // from the internet address, not GPS
      if (data.km != null) parts.push(`${rough ? "~" : ""}${data.km} KM`);
      const count = this.state.list.length;
      if (count > 1) parts.push(`${this.spotIndex() + 1}/${count}`);
      this.text(240, oy + 72, parts.join("  |  "), 16, C.title, "center", 400);

      // hero: waves left, wind right
      const hero = day.hero;
      // hero: waves left, wind right, spread out to where the circle is already wide
      const HL = 138;
      const HR = 342;
      this.text(HL, oy + 96, `${hero.label} WAVES`, 13, C.muted, "center", 180);
      this.valueWithUnit(HL, oy + 136, hero.wave, "m", hero.wave.length > 3 ? 40 : 52, C.accent);
      this.text(HL, oy + 160, `${hero.per}s  ${hero.wdir}`, 19, C.text, "center", 180);

      this.add(hmUI.widget.FILL_RECT, { x: 239, y: oy + 86, w: 2, h: 76, color: C.divider });

      this.text(HR, oy + 96, `${hero.label} WIND`, 13, C.muted, "center", 180);
      // km/h: ranges like "26-41" need a smaller size to fit next to the arrow and unit.
      const windSize = hero.wind.length > 3 ? 34 : hero.wind.length > 2 ? 42 : 52;
      const left = this.valueWithUnit(HR + 4, oy + 136, hero.wind, "km/h", windSize, C.white, 38, 18);
      this.arrow(left + 15, oy + 120, hero.from, hero.cls, 32);
      this.text(
        HR, oy + 160, `${CLASS_WORD[hero.cls]}  g${hero.gust}`, 19, C.cls[hero.cls], "center", 220
      );

      // current hour (today): a band behind the bars, hour and wind of that column,
      // drawn first so everything sits on top of it, and a marker on the tide curve
      if (day.nowCol >= 0) {
        this.add(hmUI.widget.FILL_RECT, {
          x: Math.round(X0 + colW * day.nowCol + 1),
          y: oy + BAND_TOP,
          w: Math.round(colW - 2),
          h: BAND_BOT - BAND_TOP,
          radius: 10,
          color: C.nowBand,
        });
      }

      this.drawTide(day, oy, day.nowF);

      // wave bars, one height scale for the days shown (view.maxWave, dm)
      const barW = Math.min(28, Math.round(colW * 0.5));
      for (let k = 0; k < n; k++) {
        const hgt = Math.max(6, Math.round((day.w[k] / view.maxWave) * BAR_MAX));
        this.add(hmUI.widget.FILL_RECT, {
          x: Math.round(cx(k) - barW / 2),
          y: oy + BASE - hgt,
          w: barW,
          h: hgt,
          radius: 5,
          color: periodColor(day.p[k]),
        });
        this.text(cx(k), oy + BASE - hgt - 6, (day.w[k] / 10).toFixed(1), small ? 15 : 17, C.text, "center", 44);
      }

      // hour axis
      for (let k = 0; k < n; k++) {
        const hh = (day.h[k] < 10 ? "0" : "") + day.h[k];
        this.text(cx(k), oy + BASE + 21, hh, small ? 14 : 15, k === day.nowCol ? C.accent : C.muted, "center", 40);
      }

      // wind row
      for (let k = 0; k < n; k++) {
        this.arrow(cx(k), oy + BASE + 40, day.d[k], day.c[k], 24);
        this.text(cx(k), oy + BASE + 68, String(day.k[k]), small ? 15 : 17, C.text, "center", 40);
      }

      // sunrise - sunset
      const sw = textWidth(day.sun, 16);
      const sx = 240 - (sw + 26) / 2;
      this.add(hmUI.widget.IMG, { x: Math.round(sx), y: oy + 404, src: "sun.png" });
      this.text(sx + 26, oy + 420, day.sun, 16, C.footer, "left", sw + 10);

      // status (first page only): last update or a refresh problem
      if (index === 0) {
        const updated = `UPDATED ${view.updated}`;
        // Short states (OFFLINE, Loading...) go next to the update time; errors replace it.
        let line = !status ? updated : status.length <= 12 ? `${status} | ${updated}` : status;
        // Without a GPS fix the list is only the user's own spots, not the nearest one.
        if (!status && !data.loc && !this.state.location) line += " | NO GPS YET";
        // The nearest spot may be from before a trip.
        if (!status && data.loc && data.loc.src === "old") line += " | OLD GPS";
        if (!status && this.state.phoneOld) line += " | OLD PHONE APP";
        this.text(240, oy + 446, line, 14, C.footer, "center", 280);
      }
    },

    // nowF: where the current time sits on the time axis (0..1), or null on other days.
    drawTide(day, oy, nowF) {
      const pts = day.tide;
      const tx = (f) => X0 + f * (X1 - X0);
      const ty = (v) => T_BOT - (v / 100) * (T_BOT - T_TOP);
      const top = T_TOP - 8;
      const canvas = this.add(hmUI.widget.CANVAS, {
        x: X0 - 4,
        y: oy + top,
        w: X1 - X0 + 8,
        h: T_BOT - top + 12,
      });
      // canvas coordinates are relative to the canvas
      const px = (x) => Math.round(x - (X0 - 4));
      const py = (y) => Math.round(y - top);

      const line = pts.map((v, i) => ({ x: px(tx(i / (pts.length - 1))), y: py(ty(v)) }));
      canvas.drawPoly({
        data_array: [...line, { x: px(X1), y: py(T_BOT + 4) }, { x: px(X0), y: py(T_BOT + 4) }],
        color: C.tideFill,
      });
      canvas.setPaint({ color: C.tideLine, line_width: 3 });
      for (let i = 1; i < line.length; i++) {
        canvas.drawLine({
          x1: line[i - 1].x, y1: line[i - 1].y, x2: line[i].x, y2: line[i].y, color: C.tideLine,
        });
      }

      for (const [type, time, f, level] of day.ev) {
        const x = tx(f);
        const y = ty(level);
        canvas.drawCircle({ center_x: px(x), center_y: py(y), radius: 6, color: C.tideDot });
        canvas.drawCircle({ center_x: px(x), center_y: py(y), radius: 3, color: 0x000000 });
        const anchor = x < 110 ? "left" : x > 370 ? "right" : "center";
        const ax = anchor === "left" ? x - 8 : anchor === "right" ? Math.min(x + 8, X1) : x;
        const label = `${type === "H" ? "HIGH" : "LOW"} ${time}`;
        this.text(ax, oy + (type === "H" ? y + 24 : y - 11), label, 15, C.tideDot, anchor, 120);
      }
      if (nowF != null) {
        // tide level now, interpolated between samples
        const at = nowF * (pts.length - 1);
        const i = Math.min(pts.length - 2, Math.floor(at));
        const v = pts[i] + (pts[i + 1] - pts[i]) * (at - i);
        const x = px(tx(nowF));
        const y = py(ty(v));
        canvas.drawCircle({ center_x: x, center_y: y, radius: 7, color: C.white });
        canvas.drawCircle({ center_x: x, center_y: y, radius: 4, color: C.accent });
      }
      if (day.before) this.text(X0 + 2, oy + T_BOT + 18, `< ${day.before}`, 13, C.tideDim, "left", 130);
      if (day.after) this.text(X1 - 2, oy + T_BOT + 18, `${day.after} >`, 13, C.tideDim, "right", 130);
    },
  })
);
