import { BaseSideService } from "@zeppos/zml/base-side";
import { handleGetForecast } from "./service.js";

// Runs on the phone (inside the Zepp app), which has internet access.
// All request handling lives in service.js so it can be tested in Node (tools/e2e-phone.mjs).

AppSideService(
  BaseSideService({
    onInit() {},

    onRequest(req, res) {
      if (req.method === "GET_FORECAST") {
        handleGetForecast(req.params, settings.settingsStorage, (opts) => fetch(opts)).then((answer) => {
          if (!answer.ok) console.log("forecast failed", answer.error);
          res(null, answer);
        });
      }
    },

    // Must exist, even empty: saving a setting while the watch app is closed starts this service,
    // and zml then calls it without checking. Without it the start crashed, which closed the
    // settings page on an iPhone. The spot list is read fresh for every forecast request.
    onSettingsChange() {},

    onRun() {},

    onDestroy() {},
  })
);
