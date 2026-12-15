// Settings App: the page for this app inside the Zepp phone app.
// Lets you pick your spots from the built-in catalogue and add your own.
// Stored in settingsStorage (read by the side service, see shared/spotlist.js).
import { SPOTS } from "../shared/spots";
import { SAVED_KEY, CUSTOM_KEY, parseList, validCustom } from "../shared/spotlist";

const COUNTRY = { NL: "Netherlands", BE: "Belgium", FR: "France", ES: "Spain", PT: "Portugal", MA: "Morocco" };
const MSG_KEY = "settingsMessage";

const ACCENT = "#3fc1e8";
const MUTED = "#8a9aa5";

const spotOptions = SPOTS.map((s) => ({
  name: `${COUNTRY[s.country] || s.country} · ${s.region} · ${s.name}`,
  value: s.id,
}));
const byId = {};
for (const s of SPOTS) byId[s.id] = s;

function num(v) {
  const n = parseFloat(String(v || "").replace(",", "."));
  return Number.isFinite(n) ? n : NaN;
}

AppSettingsPage({
  state: {
    form: { name: "", lat: "", lon: "", facing: "" },
  },

  build(props) {
    const storage = props.settingsStorage;
    const saved = parseList(storage.getItem(SAVED_KEY)).filter((id) => byId[id]);
    const customs = parseList(storage.getItem(CUSTOM_KEY)).filter(validCustom);
    const message = storage.getItem(MSG_KEY) || "";

    const setSaved = (ids) => storage.setItem(SAVED_KEY, JSON.stringify(ids));
    const setCustoms = (list) => storage.setItem(CUSTOM_KEY, JSON.stringify(list));
    const say = (msg) => storage.setItem(MSG_KEY, `${msg} (${new Date().toLocaleTimeString()})`);

    const form = this.state.form;
    const addCustom = () => {
      const spot = {
        id: `custom-${Date.now()}`,
        name: String(form.name || "").trim(),
        lat: num(form.lat),
        lon: num(form.lon),
        facing: Math.round(((num(form.facing) % 360) + 360) % 360),
      };
      if (!validCustom(spot)) {
        say("Could not add: fill in a name, latitude (-90..90), longitude (-180..180) and the direction the beach faces (0-359).");
        return;
      }
      this.state.form = { name: "", lat: "", lon: "", facing: "" };
      setCustoms([...customs, spot]);
      say(`Added ${spot.name}`);
    };

    const row = (label, sub, onRemove) =>
      View(
        { style: { display: "flex", flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: "6px 0" } },
        [
          View({ style: { flex: 1 } }, [
            Text({ bold: true }, label),
            Text({ style: { fontSize: "12px", color: MUTED } }, sub),
          ]),
          Button({ label: "Remove", color: "secondary", style: { fontSize: "12px", borderRadius: "16px" }, onClick: onRemove }),
        ]
      );

    const ownRows = [
      ...saved.map((id) => {
        const s = byId[id];
        return row(s.name, `${COUNTRY[s.country]} · ${s.region}`, () => setSaved(saved.filter((x) => x !== id)));
      }),
      ...customs.map((s) =>
        row(s.name, `Own spot · ${s.lat.toFixed(4)}, ${s.lon.toFixed(4)} · faces ${s.facing}°`, () =>
          setCustoms(customs.filter((x) => x.id !== s.id))
        )
      ),
    ];

    return View({ style: { padding: "12px 16px" } }, [
      Text({ bold: true, style: { fontSize: "20px", color: ACCENT, marginBottom: "4px" } }, "Tideline: surf spots"),
      Text(
        { paragraph: true, style: { fontSize: "13px", color: MUTED } },
        "The watch always opens on the spot nearest to you. Press the up/down buttons (or tap the spot name) to switch to your own spots below, ordered by distance."
      ),

      Section({ title: `Your spots (${ownRows.length})` }, [
        ownRows.length
          ? View({}, ownRows)
          : Text({ paragraph: true, style: { color: MUTED } }, "None yet. Pick spots from the catalogue or add your own below."),
      ]),

      Section({ title: "Pick from the catalogue", description: `${SPOTS.length} spots in NL, BE, FR, ES, PT and MA` }, [
        Select({
          title: "Catalogue spots",
          label: "Choose spots",
          multiple: true,
          options: spotOptions,
          value: saved,
          onChange: (value) => setSaved(Array.isArray(value) ? value : value ? [value] : []),
        }),
      ]),

      Section({ title: "Add your own spot", description: "Tip: long-press the break in Google Maps to copy its coordinates." }, [
        TextInput({ label: "Name", placeholder: "e.g. Secret reef", value: form.name, onChange: (v) => (form.name = v) }),
        TextInput({ label: "Latitude", placeholder: "e.g. 38.9755", value: form.lat, onChange: (v) => (form.lat = v) }),
        TextInput({ label: "Longitude", placeholder: "e.g. -9.4204", value: form.lon, onChange: (v) => (form.lon = v) }),
        TextInput({
          label: "Beach faces (degrees)",
          placeholder: "direction from the beach to the sea: N 0, E 90, S 180, W 270",
          value: form.facing,
          onChange: (v) => (form.facing = v),
        }),
        Button({
          label: "Add spot",
          color: "primary",
          style: { marginTop: "8px", borderRadius: "20px" },
          onClick: addCustom,
        }),
      ]),

      message ? Text({ paragraph: true, style: { fontSize: "13px", color: MUTED, marginTop: "8px" } }, message) : null,
    ].filter(Boolean));
  },
});
