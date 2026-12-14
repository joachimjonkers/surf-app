import * as hmUI from "@zos/ui";
import { log as Logger } from "@zos/utils";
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

Page(
  BasePage({
    state: {
      widgets: {},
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

      this.loadForecast();
    },

    loadForecast(attempt = 1) {
      const w = this.state.widgets;
      w.status.setProperty(hmUI.prop.TEXT, "Loading...");

      this.request({ method: "GET_FORECAST" })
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
      w.spot.setProperty(hmUI.prop.TEXT, d.spot);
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
