# Surf app — spec v0.2 (draft)

Status: draft, 2026-12-15. Built as of 2026-12-15: the chart screen (section 3), spot switching on the watch and the phone settings page (section 1). The settings page is not yet tested on a phone. Decisions marked **(decided)** came from Joachim; **(proposed)** are defaults to confirm or change.

## 1. Spots

- **(decided)** The watch opens on the spot **nearest to you**, and you can switch to your other saved spots on the watch.
- **(decided)** Spots are picked and managed **on the phone**, in the app's settings page inside the Zepp app (Zepp OS *Settings App*, synced to the watch through the side service).
- **(built)** Nearest = watch GPS (`@zos/sensor` Geolocation, needs `device:os.geolocation`). The last fix is cached, so opening the app never waits on a cold GPS start; it refreshes in the background.
- **(decided 2026-12-30)** A fix older than 12 hours is checked against a rough location from the phone's internet address (ipwho.is), after the watch kept showing Fuerteventura back in Belgium. Zepp OS offers no access to the phone's own location.
- **(built)** Your spots: any number of catalogue spots (multi-select) plus your own pins (name, lat/lon, beach facing in degrees), removable on the phone. No manual ordering: the watch orders them by distance, after the nearest spot. At most 8 in the watch list.

### Spot source

There is no free, official API with named surf spots:

| Source | Finding (2026-12-15) |
|---|---|
| OpenStreetMap `sport=surfing` | ~1,300 tags worldwide. Near Scheveningen only shops, lake windsurf clubs and an indoor pool, so no sea spots. Near Peniche usable but mixed with schools/shops. |
| Wikidata "surf break" | 4 items with coordinates. Useless. |
| Surfline / Magicseaweed | Only unofficial scrapers. Not used. |
| **SurfMap API** (surf-map.com/api) | 5,000+ hand-maintained spots, `/v1/spots/nearby`, search, hourly forecast with rating, harmonic tides. **Invite-only**. Free Developer tier: 50 calls/day, 10/min, 3-day forecast, **60 days to evaluate**, "Surf data by SurfMap" link required. After that $39/month (Starter). Storing the spot database offline is only in the custom Scale tier. Unknown: Dutch coverage, and whether spots carry a beach facing. |

**(decided 2026-12-15)** Start with the built-in catalogue for NL, BE, FR, ES, PT and MA
(`tools/spots/catalogue.src.json`, 131 spots, facing computed from terrain). SurfMap stays a
possible later provider.

Pluggable spot provider:
1. **SurfMap** for *search* and *nearby suggestions* in the phone settings once there is a key. Joachim requests an invite (contact@surf-map.com) and we first test `GET /v1/spots?q=Scheveningen`.
2. **Built-in catalogue** (Dutch coast first: Domburg, Scheveningen, Zandvoort, Wijk aan Zee, Egmond, Petten, Texel, …) with a hand-checked beach facing. Used without a key, and as the fallback.
3. **Own pin**: name + coordinates + facing set with a compass dial.

## 2. Forecast content

- **(decided)** Today + 2 days, one screen per day.
- **(decided)** Daylight hours only: sunrise to sunset of that day (Open-Meteo `daily=sunrise,sunset`, spot's local time).
- **(decided)** Shown per hour: wave height, wave period, wind speed + direction.
- **(decided)** Tide: high and low water times marked on the timeline. This is the important one.
- **(decided)** Wind coloured by how it hits the beach: **green offshore, amber cross-shore, red onshore** (wind direction vs spot facing; proposed bands: offshore within ±45° of straight offshore, onshore within ±45° of straight onshore, cross in between).
- **(decided 2026-12-15)** Units: metres, seconds, **km/h** (changed from knots), 24h clock. Not configurable.

### Data sources

| Data | Source | Note |
|---|---|---|
| Waves (height, period, direction) | Open-Meteo Marine, hourly | Already in v0.1. |
| Wind (speed, gusts, direction) | Open-Meteo Forecast, hourly, `wind_speed_unit=kmh` | km/h since 2026-12-15. |
| Sunrise / sunset | Open-Meteo Forecast `daily` | Verified: Scheveningen 08:45–16:30 on 2026-12-15. |
| Tide | Open-Meteo Marine `sea_level_height_msl`, hourly | Verified: clean semi-diurnal curve, ~2 m range at Scheveningen. H/L found as local extremes, refined to ~10 min with a parabolic fit. Open-Meteo warns tide accuracy near coasts is limited, so **validate against Rijkswaterstaat tide tables** before trusting it. Use SurfMap tides instead if we get a key. |

## 3. Watch layout: "Chart" (decided)

Round 480×480 AMOLED, black background. One day per screen:

```
        Scheveningen   1/3          spot name + index of saved spots
          1.1m  6s  W               "now" (or first daylight hour on future days), large
   ┌──────────────────────────┐
   │ ~~~\          /~~~        │     tide curve, faint, behind the bars
   │ H 06:12  L 12:20  H 18:30 │     H/L markers on the curve + times
   │  ▆  ▇  █  ▇  ▆  ▅  ▅  ▄   │     wave bars per hour (height = m, colour = period)
   │  ↙  ↙  ←  ←  ↖  ↖  ↑  ↑   │     wind arrows rotated to direction, coloured off/cross/on
   │ 15 18 22 24 20 17 14 12   │     wind km/h
   │ 09 10 11 12 13 14 15 16   │     hour axis; current hour highlighted
   └──────────────────────────┘
            Tue  ● ○ ○               day + page dots
```

- **(built)** Up to 10 daylight hours at 1 h per column; longer days switch to 2-hour columns (max 8), so the screen never scrolls sideways.
- **(proposed)** Wave bar colour encodes period (short/choppy = pale, long groundswell = deep accent), so the chart says "size and quality" without extra text.
- **(proposed)** Icons are drawn as SVG and exported to PNG in the build (arrow, tide H/L markers, wave, wind). They stay crisp at tiny sizes and are easy to recolour. The OpenAI key is only needed if we want a generated app icon / launcher art.

Built tweaks (2026-12-15): the current-hour column is a clearly lighter band with the hour in
accent blue; daylight hours and "UPDATED" use a light grey (0xb8c4cc) at 16/14 px; the day
indicator is a vertical column of dots on the right edge, matching the up/down swipe.

Layout v0.3 (2026-12-15): the column grid (tide, bars, hours, wind) sits around the middle of
the round screen, between y 168 and 384, so it can run from x 40 to 440 instead of 74 to 406.
The hero (waves, wind) is spread to x 138 / 342. The current-hour band no longer runs behind
the tide graph: it covers that column's bar, hour and wind number, with a margin all round,
and the tide graph gets its own "now" dot on the curve. Without any GPS fix yet, the status
line adds "NO GPS YET": the list is then only the user's own spots.

Fixes after the first real use in Fuerteventura (2026-12-17):
- A column stands for the clock hour(s) it is labelled with (17 = 17:00-17:59, or two hours on
  long days). The highlight, the NOW values and the tide marker all follow that; before, the
  time was rounded to the nearest column, so at 17:03 the watch showed 18:00 as NOW.
- Up to 11 one-hour columns (was 10). The payload is hourly even when the chart has 2-hour
  columns, so NOW is always this hour. Payload version 2; caches of another version are dropped.
- The tide marker sits at the exact time, not at the column centre.
- The band starts below the "< HIGH / LOW >" labels, and the chart runs x 46-434 so the band's
  corners stay inside the circle. Bars scale to the days shown, not the hidden fourth day.
- The spot name box is as wide as the circle allows (224 px); longer names scroll.

### Navigation (proposed)

- Swipe up/down: today → tomorrow → day after.
- Physical **up/down buttons**: previous/next spot (works with wet hands). **(built)**
- Tap the spot name: next spot. **(built; a picker list was dropped for now)**
- Swipe left/right: next/previous spot. **(decided 2026-12-30)** On the first spot, swipe right keeps the Zepp OS meaning (back, exit). The day on screen stays the same when switching.

## 4. Architecture

- **Phone side service** does all the work: fetches, picks daylight hours, finds tide extremes, classifies wind against spot facing, and sends a **compact** payload per spot/day (small integer arrays, no strings beyond names). BLE messages must stay small.
- **Watch** caches the last payload per spot (`device:os.local_storage`) so it opens instantly and works offline. **(built v0.3)** The payload holds no "now": 4 days with dates, per-column values (incl. gusts and wave direction) and a daylight summary per day. The watch derives today, the highlighted hour and the NOW hero from its clock in the spot's time zone (`shared/view.js`), redraws each hour, and shows `OFFLINE | UPDATED <date> HH:MM` without the phone. Before sunrise / after sunset the hero shows the nearest column, labelled with its hour (e.g. `09:00 WAVES`). The phone is asked for fresh data on every launch. While the app is open the screen stays on for 15 s (`setPageBrightTime`, reset by Zepp OS when the page closes), and lowering the wrist does not turn it off during that time (`pauseDropWristScreenOff`, called after the first draw: in simulator 2.1.3 it broke drawing when called before). The day dots are one `PAGE_INDICATOR` widget (vertical, `dot-on.png`/`dot-off.png` from `tools/make-dots.py`), so they stay in place while days swipe past.
- **Settings App** (`setting/` module) is the phone UI for the spot list; it stores the list in `settingsStorage`, which the side service reads.

## 5. Open items

1. Request a SurfMap invite (Joachim), then check Dutch coverage and whether spots have a facing.
2. ~~Catalogue regions~~: NL, BE, FR, ES, PT, MA (decided 2026-12-15); worldwide since 2026-12-30, picked on the phone in two steps: country, then spot.
3. Validate Open-Meteo tide times against Rijkswaterstaat for a few days.
4. ~~Visual mockup~~: docs/mockups/chart-v1.png, approved and built 2026-12-15. Gust label stays short ("g29"), Joachim's preference.
5. Later: session tracking (`WORKOUT_EXTENSION` app type), not part of v0.2.
