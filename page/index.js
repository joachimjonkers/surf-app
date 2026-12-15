import * as hmUI from "@zos/ui";
import { log as Logger } from "@zos/utils";
import { Geolocation } from "@zos/sensor";
import { localStorage } from "@zos/storage";
import { setScrollMode, SCROLL_MODE_SWIPER } from "@zos/page";
import { onKey, offKey, KEY_UP, KEY_DOWN, KEY_EVENT_CLICK } from "@zos/interaction";
import { BasePage } from "@zeppos/zml/base-page";

// Chart screen (docs/mockups/chart-v1.png): one 480x480 page per day, swipe up/down.
// Up/down buttons (or a tap on the spot name) switch between spots: the nearest spot first,
// then the user's own spots from the phone settings page, by distance.
// The phone side sends a ready-to-draw payload (see app-side/forecast.js).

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

// Chart geometry (same numbers as the mockup).
const X0 = 74;
const X1 = 406;
const T_TOP = 186; // tide band
const T_BOT = 226;
const BASE = 316; // bottom of the wave bars
const BAR_MAX = 44;

// Last GPS fix and forecasts, cached so the app opens (and switches spots) instantly.
const LOC_KEY = "lastLocation";
const DATA_KEY = "lastForecast"; // the nearest spot, shown on launch
const spotKey = (id) => `fc:${id}`; // per spot, for switching
// Refetch when a new fix is this far from the location the forecast was made for.
const MOVED_KM = 5;

function readJson(key) {
  try {
    const raw = localStorage.getItem(key, "");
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

const textWidth = (str, size) =>
  hmUI.getTextLayout(str, { text_size: size, text_width: SCREEN }).width;

Page(
  BasePage({
    state: {
      ui: [], // every widget currently on screen, so a redraw can remove them
      location: null, // location the shown forecast was requested for
      data: null,
      spotId: null, // spot asked for; null = the first of the list (nearest)
      list: [], // [[id, name], ...] from the last answer
      geo: null,
      onGeo: null,
    },

    build() {
      this.state.location = readJson(LOC_KEY);
      const cached = readJson(DATA_KEY);
      if (cached && cached.days) this.render(cached, "");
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
    },

    onDestroy() {
      this.stopGps();
      offKey();
    },

    // Move through the spot list; returns true so the button press is not used for scrolling.
    switchSpot(step) {
      const list = this.state.list;
      if (list.length < 2) return true;
      const at = list.findIndex(([id]) => id === (this.state.data && this.state.data.spotId));
      const next = list[(Math.max(0, at) + step + list.length) % list.length];
      this.state.spotId = next[0];
      const cached = readJson(spotKey(next[0]));
      if (cached && cached.days) this.render(cached, "Loading...");
      else this.message(`Loading ${next[1]}...`);
      this.loadForecast();
      return true;
    },

    // ---------- data ----------

    loadForecast(attempt = 1) {
      const loc = this.state.location;
      const wanted = this.state.spotId;
      this.request({
        method: "GET_FORECAST",
        params: { ...(loc ? { lat: loc.lat, lon: loc.lon } : {}), spotId: wanted },
      })
        .then((res) => {
          if (!res || !res.ok) {
            logger.log("forecast error", res && res.error);
            this.failed("No data from phone", (res && res.error) || "empty answer");
            return;
          }
          const data = res.data;
          // The user may have switched again while this request was underway.
          if (this.state.spotId !== wanted) return;
          const json = JSON.stringify(data);
          localStorage.setItem(spotKey(data.spotId), json);
          if (data.index === 0) localStorage.setItem(DATA_KEY, json);
          this.state.list = data.list || [];
          this.render(data, "");
        })
        .catch((e) => {
          logger.log("request failed", e);
          // Right after launch the BLE link to the phone may not be up yet
          // ("ble disconnect"), so retry a couple of times before giving up.
          if (attempt < 3) {
            setTimeout(() => this.loadForecast(attempt + 1), 1500);
            return;
          }
          this.failed("Phone not reachable", e && e.message ? e.message : String(e || ""));
        });
    },

    // Keep showing cached data when a refresh fails; the status line says why.
    failed(msg, detail) {
      const d = this.state.data;
      if (d) this.render(d, `${msg}: ${String(detail || "").slice(0, 40)}`);
      else this.message(msg, detail);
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
          if (!prev || approxKm(prev, fix) > MOVED_KM) {
            this.state.spotId = null; // new place: start again from the nearest spot
            this.loadForecast();
          }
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

    message(msg, detail) {
      this.clear();
      setScrollMode({ mode: SCROLL_MODE_SWIPER, options: { height: SCREEN, count: 1 } });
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
      if (data.list && data.list.length) this.state.list = data.list;
      this.clear();
      setScrollMode({
        mode: SCROLL_MODE_SWIPER,
        options: { height: SCREEN, count: data.days.length },
      });
      data.days.forEach((day, i) => this.drawDay(data, day, i, i * SCREEN, status));
    },

    drawDay(data, day, index, oy, status) {
      const n = day.h.length;
      const colW = (X1 - X0) / n;
      const cx = (k) => X0 + colW * (k + 0.5);
      const small = n > 8; // 9-10 columns: slightly smaller numbers

      // header
      const name = this.text(240, oy + 50, data.spot, 26, C.muted, "center", 400);
      name.addEventListener(hmUI.event.CLICK_UP, () => this.switchSpot(1));
      const parts = [day.title];
      if (data.km != null) parts.push(`${data.km} KM`);
      const count = (data.list || []).length;
      if (count > 1) parts.push(`${(data.index || 0) + 1}/${count}`);
      this.text(240, oy + 76, parts.join("  |  "), 16, C.title, "center", 400);

      // hero: waves left, wind right
      const hero = day.hero;
      this.text(158, oy + 100, `${hero.label} WAVES`, 13, C.muted, "center", 170);
      this.valueWithUnit(158, oy + 142, hero.wave, "m", hero.wave.length > 3 ? 38 : 50, C.accent);
      this.text(158, oy + 166, `${hero.per}s  ${hero.wdir}`, 19, C.text, "center", 170);

      this.add(hmUI.widget.FILL_RECT, { x: 239, y: oy + 90, w: 2, h: 78, color: C.divider });

      this.text(322, oy + 100, `${hero.label} WIND`, 13, C.muted, "center", 170);
      // km/h: ranges like "26-41" need a smaller size to fit next to the arrow and unit.
      const windSize = hero.wind.length > 3 ? 32 : hero.wind.length > 2 ? 40 : 50;
      const left = this.valueWithUnit(326, oy + 142, hero.wind, "km/h", windSize, C.white, 38, 18);
      this.arrow(left + 15, oy + 126, hero.from, hero.cls, 32);
      this.text(
        322, oy + 166, `${CLASS_WORD[hero.cls]}  g${hero.gust}`, 19, C.cls[hero.cls], "center", 220
      );

      // current hour band (today)
      if (day.nowCol >= 0) {
        this.add(hmUI.widget.FILL_RECT, {
          x: Math.round(X0 + colW * day.nowCol + 1),
          y: oy + T_TOP - 6,
          w: Math.round(colW - 2),
          h: BASE + 82 - T_TOP,
          radius: 8,
          color: C.nowBand,
        });
      }

      this.drawTide(day, oy);

      // wave bars, one height scale for all days (data.maxWave, dm)
      for (let k = 0; k < n; k++) {
        const hgt = Math.max(6, Math.round((day.w[k] / data.maxWave) * BAR_MAX));
        this.add(hmUI.widget.FILL_RECT, {
          x: Math.round(cx(k) - (small ? 9 : 11)),
          y: oy + BASE - hgt,
          w: small ? 18 : 22,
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
        this.text(cx(k), oy + BASE + 78, String(day.k[k]), small ? 15 : 17, C.text, "center", 40);
      }

      // sunrise - sunset
      const sw = textWidth(day.sun, 16);
      const sx = 240 - (sw + 26) / 2;
      this.add(hmUI.widget.IMG, { x: Math.round(sx), y: oy + 410, src: "sun.png" });
      this.text(sx + 26, oy + 426, day.sun, 16, C.footer, "left", sw + 10);

      // day dots: a vertical column on the right edge, because days change with an up/down swipe
      const days = data.days.length;
      for (let d = 0; d < days; d++) {
        this.add(hmUI.widget.CIRCLE, {
          center_x: 458,
          center_y: oy + 240 - ((days - 1) * 16) / 2 + d * 16,
          radius: 4,
          color: d === index ? C.accent : C.dotOff,
        });
      }

      // status (first page only): last update or a refresh problem
      if (index === 0) {
        this.text(240, oy + 452, status || `UPDATED ${data.updated}`, 14, C.footer, "center", 240);
      }
    },

    drawTide(day, oy) {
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
        const anchor = x < 150 ? "left" : x > 330 ? "right" : "center";
        const ax = anchor === "left" ? x - 8 : anchor === "right" ? x + 8 : x;
        const label = `${type === "H" ? "HIGH" : "LOW"} ${time}`;
        this.text(ax, oy + (type === "H" ? y + 24 : y - 11), label, 15, C.tideDot, anchor, 120);
      }
      if (day.before) this.text(X0 + 2, oy + T_BOT + 22, `< ${day.before}`, 13, C.tideDim, "left", 130);
      if (day.after) this.text(X1 - 2, oy + T_BOT + 22, `${day.after} >`, 13, C.tideDim, "right", 130);
    },
  })
);
