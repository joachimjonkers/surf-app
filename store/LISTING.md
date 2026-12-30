# Zepp store listing: Tideline 1.1.4

Submit at https://console.zepp.com → Application → Tideline → fill in the release page.

| Field | Value |
|---|---|
| appId | 1141671 |
| App name | Tideline - Surf Forecast |
| Service category / classification | General / Utilities |
| Price | Free |
| Distribution | Global |
| Package | Built from a clean copy, see below. Do not use a .zab made by `zeus preview`: it only covers one watch |
| Version and devices | filled in from the package |
| Language | English (en-US) |
| Icon | `icon-240.png` |
| Screenshots | `screenshot-1-today.png`, `screenshot-2-tomorrow.png`, `screenshot-3-onshore.png` |
| Permissions | location, local storage, device information |
| Third-party SDK | `@zeppos/zml` 0.0.38, Zepp's own library, for messages between watch and phone |

Submitted: 1.1.4 on 30 December 2026 (review takes 1-5 working days).

## Building the package

`zeus build` puts every file of the project folder in the .zab, also untracked ones and earlier
packages (1.1.4 grew to 10 MB that way). Build from a clean export instead:

```bash
mkdir -p /tmp/tideline && git archive HEAD ':!store' ':!docs' ':!tools' | tar -x -C /tmp/tideline && cp -R node_modules /tmp/tideline/ && cd /tmp/tideline && zeus build
```

## App profile (short)

Waves, wind and tides through the day for the surf spot nearest to you.

## App details

Tideline shows the surf forecast for the nearest spot at a glance.

- Today and the next two days, one screen per day
- Wave height and period, hour by hour
- Wind and gusts, coloured offshore, cross-shore or onshore for that beach
- High and low tide times on the same timeline
- Opens on the spot nearest to you; swipe left or right for your saved spots
- The last forecast stays on the watch, so it works at the beach without your phone

Almost 300 surf spots in 53 countries are built in. Pick yours on Tideline's settings page in the
Zepp app, or add any other spot: enter the coordinates and the direction the beach faces.

Your phone needs an internet connection to update the forecast. Free, no ads, no account.

Weather data by Open-Meteo.com (CC BY 4.0). Forecasts and tide times are model estimates.

## Privacy statement

Paste the text of [PRIVACY.md](../PRIVACY.md).

## Release notes (if asked)

First public release.
