# Tideline — Amazfit Surf Forecast

Zepp OS app for the Amazfit T-Rex 3.

Surf forecast on the wrist.

> [!NOTE]
> **Only tested on the Amazfit T-Rex 3** (480 x 480, round). The app is built
> for every round 480 x 480 Zepp OS watch with API_LEVEL 4.0 or higher (such as the T-Rex 3 Pro 48 mm
> and Balance 2) and should work there too. It does not install on other screen sizes.

## Target device

| | |
|---|---|
| Watch | Amazfit T-Rex 3; other round 480 × 480 watches should work but are untested |
| Screen | 480 × 480, round |
| Zepp OS | 4.5 per the docs. Zeus's live device list (Dec 2026) says 6.0 / API 5.0 ("Matterhorn") |
| API_LEVEL used | **4.0** (`minVersion` in `app.json`), so the app also runs on older firmware |

Check the watch's firmware version before using API 5.0 features.

## How it is built

```
watch (page/)  ──this.request()──▶  phone (app-side/)  ──fetch()──▶  Open-Meteo
     ▲                                     │
     └──────────── small JSON ─────────────┘
```

- `page/`: the UI on the watch. It cannot reach the internet by itself. One 480x480 page per day
  (today + 2), swiped up/down: wave and wind "now" (today) or daylight ranges, a tide strip with
  high/low times, hourly wave bars coloured by period, wind arrows coloured offshore / cross /
  onshore. Design: `docs/mockups/chart-v1.png`. The last forecast is cached for instant opening
  and for use without the phone (see "Offline" below).
- `shared/view.js`: decides on the watch what "now" is for a (possibly cached) forecast:
  which days to show, "TODAY", the highlighted hour and the NOW values.
- `app-side/forecast.js`: turns the Open-Meteo responses into the small ready-to-draw payload
  (about 1.4 KB for three days). `node tools/forecast-check.mjs <spotId>` prints it for any spot.
- `app-side/`: the side service. It runs inside the Zepp phone app and does the HTTP calls.
- `setting/`: the settings page in the Zepp phone app. Pick your spots from the catalogue
  (multi-select) or add your own (name, coordinates, beach facing). Stored in settings storage.
- `shared/spotlist.js`: the watch's spot list. The nearest spot first, then your own spots by
  distance (or in saved order without a GPS fix). Swipe left/right, use the up/down
  buttons or tap the spot name to switch spots (a carousel: after the last spot comes the first; leave the app with the
  back button); the header shows e.g. `2/3`. Each spot's last forecast is cached on the watch.
- `shared/spots.js`: the built-in spot catalogue (generated, see below). Only the phone side loads it.
- `shared/geo.js`: distance and nearest-spot lookup.
- Offline: surf spots often have no reception and the phone stays on the beach. The phone
  sends 4 days with plain dates and times and no "now" in them; the watch works out today, the
  current hour and the NOW values from its own clock (`shared/view.js`) and redraws when the
  hour moves on. A forecast fetched yesterday still shows today + 2 days. Without the phone the
  status line reads `OFFLINE | UPDATED 15 DEC 15:12`. After 4 days the cache runs out and the
  watch asks for the phone.
- Location: the watch tries for one GPS fix per launch and caches it with its time. A fix of up to
  12 hours old picks the nearest spot. With an older one (or none) the phone looks up a rough
  location from its internet address (`app-side/locate.js`), and GPS takes over when it gets a fix.
  - `~74 KM` in the header means the rough location was used. An old fix within 100 km of it is
    kept, because it is more precise. `OLD GPS` means the lookup failed, so the spot may be from
    before a trip.
  - The lookup is ignored when its time zone differs from the phone's (roaming data and VPNs often
    surface in another country). It cannot catch this between countries in the same time zone.
  - Privacy: the lookup is a request to [ipwho.is](https://ipwhois.io), which sees the phone's IP
    address. The forecast requests to Open-Meteo carry the coordinates of the spot, not yours.
  - Without any location: your first saved spot, or Scheveningen.
- Data comes from the [Open-Meteo Marine API](https://open-meteo.com/en/docs/marine-weather-api) (waves and swell) and the Forecast API (wind). Both are free and need no API key.

## Spot catalogue

`tools/spots/catalogue.src.json` lists the spots: id, name, country, region, lat, lon, and an
optional 7th value to override the beach facing by hand. About 300 spots in 53
countries; a new country also needs a name in `COUNTRY` in `setting/index.js`.

```bash
node tools/spots/build.mjs --reverse   # check every spot, compute facing, write shared/spots.js
node tools/spots/test.mjs              # catalogue and nearest-spot checks
node tools/e2e-phone.mjs               # phone side end to end against live Open-Meteo
node tools/side-start.mjs              # the phone service survives a settings change
```

`tools/e2e-phone.mjs` runs the phone side (`app-side/service.js`) with a fetch that behaves
like the real Zepp phone app (it re-encodes URLs and returns the body as text), for every
catalogue spot and the spot-list scenarios, and checks the payload the watch receives. Run it
before every `npm run preview`: the simulator cannot catch phone-only behaviour.

`build.mjs` samples a ring of points around each spot with the Open-Meteo elevation API
(open water is exactly 0 m). From that it computes the **facing**, the bearing from the beach to
open water, which drives the offshore/onshore wind colour. It also flags spots that look
inland, offshore or on an ambiguous coastline. `--reverse` adds the OpenStreetMap place name and
country for each spot, to catch coordinates in the wrong town. Results are cached in
`tools/spots/.cache.json`. Open-Meteo counts every sampled coordinate as one call (600 a minute,
10,000 a day), so a full run from an empty cache takes about 8 minutes.

## Toolchain

- Node 24 (nvm) and the Zeus CLI 1.10.3: `npm i -g @zeppos/zeus-cli`
- The Zepp OS Simulator 2.1.3 for macOS Apple Silicon, from the
  [download page](https://docs.zepp.com/docs/guides/tools/simulator/download/).
  It is installed at `/Applications/simulator.app`, signed by Zepp, Inc. and notarized by Apple.
  In the simulator, open the device download manager, download **Amazfit T-Rex 3** and start it.
  The v2 simulator runs the T-Rex 3 model (firmware v1.0.2) without tun/tap or Reduced Security.

<img src="docs/simulator.png" width="480" alt="Tideline chart screen in the T-Rex 3 simulator (Ribeira d'Ilhas)">

## Daily loop

```bash
npm run build     # compile to dist/*.zab (checks that the code compiles)
npm run dev       # compile, install in the running simulator, live-reload on save
npm run preview   # QR code to sideload onto the real watch (needs `zeus login` + Zepp app developer mode)
```

`zeus dev` needs the simulator open with its "Device Simulator" switched on.
`zeus status` shows whether the CLI can see the simulator.

## Notes and gotchas

- `zeus dev` asks questions (simulator host, then device). Press Enter for 127.0.0.1, then pick
  **Amazfit T-Rex 3**. The watch display is a separate "Zepp OS Simulator" window (QEMU). App logs
  appear under **Console** in the main simulator window.
- Right after launch the BLE link to the phone side can still be down (`ble disconnect`).
  The page retries the request up to 3 times.
- Every file change inside the project triggers a rebuild and relaunches the app, so keep
  scratch files outside the project.
- The "Updated" time is in the phone's time zone, sent along with the forecast (`ltz`). Everything
  else (hours, tides, sunrise, NOW) is in the spot's local time (Open-Meteo `timezone=auto`).
- The simulator's watch clock runs in UTC, so it cannot show time zone bugs in watch code.

- The simulator has no GPS setting. Its fixed position is 34.05 N, 118.25 E (eastern China),
  so in the simulator the nearest catalogue spot is Texel Paal 17 at about 8,400 km. The page
  reads coordinates as DMS and applies the N/S/E/W letter itself, so the sign never depends on
  how a firmware formats decimal degrees.
- Do not stop the Geolocation sensor from inside its own `onChange` callback. The app hung in
  the simulator when it did; the page now stops it in a `setTimeout`.
- Open-Meteo rate limits (600 calls a minute) are shared by everything on this machine, including
  `tools/spots/build.mjs`. While it runs, the app's forecast calls can fail with a rate-limit error.
- The Zepp phone app percent-encodes request URLs again, so the side service sends query
  parameters unencoded (`,` stays `,`). Encoded commas arrived as `%252C` and Open-Meteo
  answered "Cannot initialize SurfacePressureAndHeightVariable". The simulator does not
  double-encode, so this only failed on a real phone.
- On a cold start the simulator can load the page twice, and the second load can stop halfway
  through the chart with `cannot read property 'id' of undefined`. Open the app again.
- After an update the Zepp phone app can keep showing an old settings page, even after removing and
  reinstalling the app (seen 2026-12-30 with 1.1.1; the package itself was right). It is stored per
  `appId`: the same build with another `appId` showed the new page (iPhone, sideloaded). A plain update
  (1.1.4 to 1.1.5, same `appId`) did not refresh it either. Not known yet for installs from the store. To test
  settings changes on a phone, preview a copy of the project with a fresh `appId`. The settings page
  title shows its version, and the watch adds `OLD PHONE APP` when the phone service is another
  version. Raise `shared/version.js` together with `app.json`.
- `swipeToIndex({ index })` is 0-based, `getSwiperIndex()` is 1-based.
- The settings page runs in the simulator: select the app under Apps, then press **Settings**
  in the top bar. It opens an "app-settings" window whose storage is shared with the side
  service, so the whole chain (settings page -> phone service -> watch) can be tested locally.
- On that page `build()` only re-runs when settings storage changes, so anything shown on
  screen (form drafts, messages) lives in storage. The multi-select `Select` does not show
  saved values as checked (picking replaced the list), so adding uses a single-select.
- Timers (`setTimeout`) can run much later than asked in the simulator (a 4 s timeout fired
  after 97 s), so don't judge timing there.
- Two quick edits can trigger two rebuilds of which only the first relaunches the app.
  `touch page/index.js` forces another relaunch.
- Open-Meteo's hourly sea level has small wobbles (e.g. +0.08 m mid-ebb at Texel). Tide turns
  closer than 15% of the range are dropped in pairs, smallest first.
- Use ASCII punctuation in UI strings. The watch fonts may not have glyphs such as `…` or `–`.
- Keep the payloads between the phone and the watch small. The Bluetooth link is slow.
- `appId` 1141671 is registered in the Zepp developer console (console.zepp.com) as
  "Tideline - Surf Forecast" (registered 2026-12-15, status "Ready for Submission"; nothing
  submitted to the store). The console limits app names to 30 characters.
- App icon: `assets/common.w480-r/icon.png` (248 px), from `docs/icon/tideline.svg`, a spiral wave
  built from circles (`docs/icon/spiral-colours.build.mjs`, colourway V5).
- The template's npm install fails when it runs inside `zeus create`, because of the space in the
  "Project X" path. Run `npm install` by hand afterwards.
- `zeus create` asks its questions interactively and cannot be answered with flags.
- Session tracking later: Zeus offers a `WORKOUT_EXTENSION` app type
  (`zeus create --appType WORKOUT_EXTENSION`), which may be the route for adding surf to the
  watch's workout tracking. Check this before building it.

## Data and privacy

[Weather data by Open-Meteo.com](https://open-meteo.com/) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)),
rounded and combined by Tideline. Open-Meteo's free API is for non-commercial use.
See [PRIVACY.md](PRIVACY.md) for what the app does with your location.

## License

[MIT](LICENSE)
