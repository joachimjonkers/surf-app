# Zepp store listing: Tideline 1.0.0

Submit at https://console.zepp.com → Application → Tideline → fill in the release page.

| Field | Value |
|---|---|
| appId | 1141671 |
| App name | Tideline - Surf Forecast |
| Category | Sports or weather, whichever the list offers |
| Price | Free |
| Countries | Netherlands, Belgium, France, Spain, Portugal, Morocco (where the built-in spots are); more is fine, users can add their own spots |
| Package | `Tideline-1.0.0-upload.zab` in this folder (a copy of the `zeus build` output; not in git). Do not use a .zab made by `zeus preview`: it only covers one watch |
| Version and devices | filled in from the package |
| Language | English (en-US) |
| Icon | `icon-240.png` |
| Screenshots | `screenshot-1-today.png`, `screenshot-2-tomorrow.png`, `screenshot-3-onshore.png` |
| Preview image | `preview-1280x720.png` (Zepp's guide gives no size; resize if the console asks) |
| Permissions | location, local storage, device information |
| Third-party SDK | `@zeppos/zml` 0.0.38, Zepp's own library, for messages between watch and phone |

## App profile (short)

Waves, wind and tides through the day for the surf spot nearest to you.

## App details

Tideline shows the surf forecast for the nearest spot at a glance.

- Today and the next two days, one screen per day
- Wave height and period, hour by hour
- Wind and gusts, coloured offshore, cross-shore or onshore for that beach
- High and low tide times on the same timeline
- Opens on the spot nearest to you; press up or down for your saved spots
- The last forecast stays on the watch, so it works at the beach without your phone

133 surf spots are built in, in the Netherlands, Belgium, France, Spain, Portugal and Morocco. Add
spots anywhere else on Tideline's settings page in the Zepp app: enter the coordinates and the
direction the beach faces.

Your phone needs an internet connection to update the forecast. Free, no ads, no account.

Weather data by Open-Meteo.com (CC BY 4.0). Forecasts and tide times are model estimates.

## Privacy statement

Paste the text of [PRIVACY.md](../PRIVACY.md).

## Release notes (if asked)

First public release.
