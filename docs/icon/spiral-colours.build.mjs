// T1 spiral (full disc) with different fills. Same geometry as docs/icon/spiral.build.mjs.
import { writeFileSync } from "node:fs";
const R = 124, C = 124, c1 = [146, 186], r1 = 66, c2 = [171, 205], r2 = 39, wFrom = 8, wTo = 100;
const rad = (d) => (d * Math.PI) / 180, W = r1 + 40;
const p = (a) => `${(c2[0] + W * Math.cos(rad(a))).toFixed(1)},${(c2[1] + W * Math.sin(rad(a))).toFixed(1)}`;
const wedge = `M${c2[0]},${c2[1]} L${p(wFrom)} A${W} ${W} 0 0 1 ${p(wTo)} Z`;
const shapeDefs = `<mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="248" height="248">
<rect width="248" height="248" fill="black"/><circle cx="${C}" cy="${C}" r="${R}" fill="white"/>
<circle cx="${c1[0]}" cy="${c1[1]}" r="${r1}" fill="black"/><path d="${wedge}" fill="white"/>
<circle cx="${c2[0]}" cy="${c2[1]}" r="${r2}" fill="white"/></mask>
<clipPath id="clip"><circle cx="${C}" cy="${C}" r="${R}"/></clipPath>`;
const icon = (defs, layers) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 248 248" width="248" height="248">
<defs>${shapeDefs}${defs}</defs><g mask="url(#m)" clip-path="url(#clip)">${layers}</g></svg>`;
const solid = (c) => icon("", `<rect width="248" height="248" fill="${c}"/>`);
const lin = (id, stops, x1 = 0, y1 = 0, x2 = 0, y2 = 1) =>
  `<linearGradient id="${id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join("")}</linearGradient>`;
const grain = `<filter id="grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="1.1" numOctaves="2" seed="7" result="n"/><feColorMatrix in="n" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.9 -0.35"/></filter>`;
const variants = {
  v1: ["Teal", solid("#0FB5A6")],
  v2: ["Sea green", solid("#12A86B")],
  v3: ["Petrol", solid("#0E7C8C")],
  v4: ["Lagoon gradient", icon(lin("g", [[0, "#2FD6B8"], [1, "#1565D8"]]), `<rect width="248" height="248" fill="url(#g)"/>`)],
  v5: ["Deep water gradient", icon(lin("g", [[0, "#5EE6C9"], [0.55, "#0E9AA7"], [1, "#0B3B6E"]]), `<rect width="248" height="248" fill="url(#g)"/>`)],
  v6: ["Diagonal sunset-sea", icon(lin("g", [[0, "#1DE9B6"], [1, "#1E6FF0"]], 0, 0, 1, 1), `<rect width="248" height="248" fill="url(#g)"/>`)],
  v7: ["Teal + swell lines", icon(`<pattern id="s" width="248" height="14" patternUnits="userSpaceOnUse"><path d="M0 7 Q 15.5 2 31 7 T 62 7 T 93 7 T 124 7 T 155 7 T 186 7 T 217 7 T 248 7" fill="none" stroke="#ffffff" stroke-opacity="0.13" stroke-width="2.4"/></pattern>`,
    `<rect width="248" height="248" fill="#0FA39A"/><rect width="248" height="248" fill="url(#s)"/>`)],
  v8: ["Gradient + grain", icon(lin("g", [[0, "#34D6B4"], [1, "#0F5FC4"]]) + grain,
    `<rect width="248" height="248" fill="url(#g)"/><rect width="248" height="248" filter="url(#grain)" opacity="0.55"/>`)],
};
for (const [k, [, s]] of Object.entries(variants)) writeFileSync(`${k}.svg`, s);
writeFileSync("labels.json", JSON.stringify(Object.fromEntries(Object.entries(variants).map(([k, [l]]) => [k, l]))));
console.log(Object.keys(variants).join(" "));
