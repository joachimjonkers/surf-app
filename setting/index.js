// Settings App: Tideline's page inside the Zepp phone app.
// Pick spots from the built-in catalogue and add your own; stored in settingsStorage
// (read by the side service, see shared/spotlist.js).
//
// Notes from testing in the simulator (2026-12-15):
// - build() only re-runs when settingsStorage changes, so anything that must show on screen
//   (draft form values, messages) is kept in storage, not in this.state.
// - Select ignores its value unless it has a settingsKey, and on a real iPhone choosing an option
//   closed the page (2026-12-30), so the spot picker uses buttons.
import { SPOTS } from "../shared/spots";
import { SAVED_KEY, CUSTOM_KEY, parseList, validCustom } from "../shared/spotlist";
import { VERSION } from "../shared/version";

const COUNTRY = {
  AR: "Argentina", AU: "Australia", BB: "Barbados", BE: "Belgium", BR: "Brazil", CA: "Canada",
  CL: "Chile", CN: "China", CR: "Costa Rica", CV: "Cape Verde", DE: "Germany", DK: "Denmark",
  DO: "Dominican Republic", EC: "Ecuador", ES: "Spain", FJ: "Fiji", FR: "France",
  GB: "United Kingdom", GH: "Ghana", GT: "Guatemala", ID: "Indonesia", IE: "Ireland",
  IL: "Israel", IN: "India", IT: "Italy", JP: "Japan", KR: "South Korea", LK: "Sri Lanka",
  MA: "Morocco", MU: "Mauritius", MV: "Maldives", MX: "Mexico", MY: "Malaysia", MZ: "Mozambique",
  NI: "Nicaragua", NL: "Netherlands", NO: "Norway", NZ: "New Zealand", PA: "Panama", PE: "Peru",
  PF: "French Polynesia", PH: "Philippines", PR: "Puerto Rico", PT: "Portugal", RE: "Reunion",
  SN: "Senegal", SV: "El Salvador", TH: "Thailand", TW: "Taiwan", US: "United States",
  UY: "Uruguay", VN: "Vietnam", ZA: "South Africa",
};
const countryName = (cc) => COUNTRY[cc] || cc;
const COUNTRY_KEY = "pickCountry"; // the country chosen in the first step of the spot picker
const MSG_KEY = "settingsMessage";
const DRAFT = { name: "draftName", lat: "draftLat", lon: "draftLon", facing: "draftFacing" };

const ACCENT = "#0e9aa7";
const MUTED = "#7a8790";
const H = { fontSize: "16px", fontWeight: "bold", margin: "22px 0 6px", display: "block" };

const byId = {};
for (const s of SPOTS) byId[s.id] = s;

function num(v) {
  const n = parseFloat(String(v || "").replace(",", "."));
  return Number.isFinite(n) ? n : NaN;
}

AppSettingsPage({
  build(props) {
    const storage = props.settingsStorage;
    const saved = parseList(storage.getItem(SAVED_KEY)).filter((id) => byId[id]);
    const customs = parseList(storage.getItem(CUSTOM_KEY)).filter(validCustom);
    const message = storage.getItem(MSG_KEY) || "";
    const draft = {};
    for (const k of Object.keys(DRAFT)) draft[k] = storage.getItem(DRAFT[k]) || "";

    const setSaved = (ids) => storage.setItem(SAVED_KEY, JSON.stringify(ids));
    const setCustoms = (list) => storage.setItem(CUSTOM_KEY, JSON.stringify(list));
    const say = (msg) => storage.setItem(MSG_KEY, msg);

    const addCustom = () => {
      const spot = {
        id: `custom-${Date.now()}`,
        name: draft.name.trim(),
        lat: num(draft.lat),
        lon: num(draft.lon),
        facing: Math.round(((num(draft.facing) % 360) + 360) % 360),
      };
      if (!validCustom(spot)) {
        say("Could not add: fill in a name, latitude (-90 to 90), longitude (-180 to 180) and the direction the beach faces (0-359).");
        return;
      }
      setCustoms([...customs, spot]);
      for (const k of Object.values(DRAFT)) storage.removeItem(k);
      say(`Added ${spot.name}.`);
    };

    const row = (title, sub, onRemove) =>
      View(
        {
          style: {
            display: "flex", flexDirection: "row", alignItems: "center",
            justifyContent: "space-between", padding: "8px 0", borderBottom: "1px solid #e4e8ea",
          },
        },
        [
          View({ style: { display: "flex", flexDirection: "column", flex: 1, paddingRight: "8px" } }, [
            Text({ bold: true, style: { display: "block", fontSize: "15px" } }, title),
            Text({ style: { display: "block", fontSize: "12px", color: MUTED } }, sub),
          ]),
          Button({
            label: "Remove",
            style: { fontSize: "12px", borderRadius: "14px", padding: "2px 12px", background: "#e9eef0", color: "#3a4a52" },
            onClick: onRemove,
          }),
        ]
      );

    const link = (label, source) =>
      View({ style: { padding: "4px 0" } }, [
        Link({ source }, [Text({ style: { fontSize: "13px", color: ACCENT } }, label)]),
      ]);

    const ownRows = [
      ...saved.map((id) => {
        const s = byId[id];
        return row(s.name, `${countryName(s.country)} · ${s.region}`, () => {
          setSaved(saved.filter((x) => x !== id));
          say(`Removed ${s.name}.`);
        });
      }),
      ...customs.map((s) =>
        row(s.name, `Own spot · ${s.lat.toFixed(4)}, ${s.lon.toFixed(4)} · faces ${s.facing}°`, () => {
          setCustoms(customs.filter((x) => x.id !== s.id));
          say(`Removed ${s.name}.`);
        })
      ),
    ];

    // Spot picker in two steps: tap a country, then tap its spots to add them. Plain buttons, not
    // Select: on a real iPhone, choosing a country in a Select closed the whole settings page.
    const perCountry = {};
    for (const s of SPOTS) perCountry[s.country] = (perCountry[s.country] || 0) + 1;
    const countries = Object.keys(perCountry).sort((a, b) => (countryName(a) < countryName(b) ? -1 : 1));
    const stored = storage.getItem(COUNTRY_KEY);
    const country = perCountry[stored] ? stored : "";
    const setCountry = (cc) => storage.setItem(COUNTRY_KEY, cc);

    const chip = (label, onClick, on) =>
      Button({
        label,
        style: {
          fontSize: "13px", borderRadius: "16px", padding: "4px 12px", margin: "0 8px 8px 0", boxShadow: "none",
          background: on ? "#cdebee" : "#e9eef0", color: on ? "#075e67" : "#1b2a33",
        },
        onClick,
      });
    const chips = (list) =>
      View({ style: { display: "flex", flexDirection: "row", flexWrap: "wrap", marginTop: "10px" } }, list);

    const picker = country
      ? [
          chips([chip("< All countries", () => setCountry(""))]),
          Text({ bold: true, style: { display: "block", fontSize: "15px" } }, countryName(country)),
          chips(
            SPOTS.filter((s) => s.country === country).map((s) =>
              saved.includes(s.id)
                ? chip(`${s.name} (added)`, () => setSaved(saved.filter((x) => x !== s.id)), true)
                : chip(`+ ${s.name}`, () => setSaved([...saved, s.id]))
            )
          ),
        ]
      : [chips(countries.map((cc) => chip(`${countryName(cc)} (${perCountry[cc]})`, () => setCountry(cc))))];

    const input = (key, label, placeholder) =>
      TextInput({
        label,
        placeholder,
        value: draft[key],
        subStyle: { color: "#1b2a33" },
        onChange: (v) => storage.setItem(DRAFT[key], String(v)),
      });

    const yours = [
      Text({ style: H }, `Your spots (${ownRows.length})`),
      ownRows.length
        ? View({}, ownRows)
        : Text({ paragraph: true, style: { display: "block", color: MUTED, fontSize: "13px" } }, "None yet. Add spots from the catalogue or your own below."),
    ];
    const catalogue = [
      Text({ style: H }, "Add a spot from the catalogue"),
      Text(
        { style: { display: "block", fontSize: "12px", color: MUTED } },
        country
          ? "Tap a spot to add it, or tap it again to remove it."
          : `${SPOTS.length} spots in ${countries.length} countries. Tap a country to see its spots.`
      ),
      ...picker,
    ];

    return View({ style: { padding: "14px 18px 28px" } }, [
      Text({ bold: true, style: { display: "block", fontSize: "22px", color: ACCENT } }, `Tideline ${VERSION}`),
      Text(
        { paragraph: true, style: { display: "block", fontSize: "13px", color: MUTED, marginTop: "4px" } },
        "The watch opens on the surf spot nearest to you. Swipe left or right (or press the up/down buttons) to switch to your own spots below, ordered by distance."
      ),

      message
        ? Text({ paragraph: true, style: { display: "block", fontSize: "13px", color: ACCENT, marginTop: "10px" } }, message)
        : null,

      // With a country open, its spots come first: adding one then does not move the buttons.
      ...(country ? [...catalogue, ...yours] : [...yours, ...catalogue]),

      Text({ style: H }, "Add your own spot"),
      Text(
        { paragraph: true, style: { display: "block", fontSize: "12px", color: MUTED } },
        "Tip: long-press the break in Google Maps to copy its coordinates. Beach faces = direction from the beach to the sea (N 0, E 90, S 180, W 270)."
      ),
      input("name", "Name", "e.g. Secret reef"),
      input("lat", "Latitude", "e.g. 38.9755"),
      input("lon", "Longitude", "e.g. -9.4204"),
      input("facing", "Beach faces (degrees)", "e.g. 270 for a west-facing beach"),
      Button({
        label: "Add spot",
        color: "primary",
        style: { marginTop: "10px", borderRadius: "20px", background: ACCENT },
        onClick: addCustom,
      }),

      // Attribution required by Open-Meteo and its model providers (https://open-meteo.com/en/licence).
      Text({ style: H }, "Data and privacy"),
      link("Weather data by Open-Meteo.com", "https://open-meteo.com/"),
      Text(
        { paragraph: true, style: { display: "block", fontSize: "12px", color: MUTED } },
        "Waves, tides and wind, rounded and combined by Tideline. Based on models from Météo-France and Copernicus Marine, ECMWF, DWD, NOAA and other national weather services."
      ),
      link("Data licence: CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/"),
      link("Privacy statement", "https://github.com/joachimjonkers/tideline/blob/main/PRIVACY.md"),
    ].filter(Boolean));
  },
});
