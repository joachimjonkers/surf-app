# Surf — Zepp OS app for Amazfit T-Rex 3

Surf forecast on the wrist. Session tracking may follow later.

## Target device

| | |
|---|---|
| Watch | Amazfit T-Rex 3 (not Pro) |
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

- `page/`: the UI on the watch. It cannot reach the internet by itself.
- `app-side/`: the side service. It runs inside the Zepp phone app and does the HTTP calls.
- `setting/`: the settings page in the Zepp phone app. This is planned, for choosing a spot.
- `utils/config/spot.js`: the default spot, for now Scheveningen.
- Data comes from the [Open-Meteo Marine API](https://open-meteo.com/en/docs/marine-weather-api) (waves and swell) and the Forecast API (wind). Both are free and need no API key.

## Toolchain

- Node 24 (nvm) and the Zeus CLI 1.10.3: `npm i -g @zeppos/zeus-cli`
- The Zepp OS Simulator 2.1.3 for macOS Apple Silicon, from the
  [download page](https://docs.zepp.com/docs/guides/tools/simulator/download/).
  It is installed at `/Applications/simulator.app`, signed by Zepp, Inc. and notarized by Apple.
  In the simulator, open the device download manager, download **Amazfit T-Rex 3** and start it.
  The v2 simulator runs the T-Rex 3 model (firmware v1.0.2) without tun/tap or Reduced Security.

![Surf v0.1 in the T-Rex 3 simulator](docs/simulator-v0.1.png)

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
- The "Updated" time is the spot's local time (Open-Meteo `timezone=auto`).

- Use ASCII punctuation in UI strings. The watch fonts may not have glyphs such as `…` or `–`.
- Keep the payloads between the phone and the watch small. The Bluetooth link is slow.
- `appId` 24794 comes from the template. Register an app in the Zepp developer console and
  use its ID before sideloading, so it cannot clash with another app.
- The template's npm install fails when it runs inside `zeus create`, because of the space in the
  "Project X" path. Run `npm install` by hand afterwards.
- `zeus create` asks its questions interactively and cannot be answered with flags.
- Session tracking later: Zeus offers a `WORKOUT_EXTENSION` app type
  (`zeus create --appType WORKOUT_EXTENSION`), which may be the route for adding surf to the
  watch's workout tracking. Check this before building it.
