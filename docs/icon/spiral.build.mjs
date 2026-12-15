// Spiral wave icon, 248x248, built from circles. Writes t1.svg (full disc) and t2.svg (flat base).
import { writeFileSync } from "node:fs";
const BLUE = "#1E6FF0";
const R = 124, C = 124;

function svg({ baseY, c1, r1, c2, r2, wedgeFrom, wedgeTo }) {
  const rad = (d) => (d * Math.PI) / 180;
  // wedge: blue sector from the small circle's centre (joins the curl to the body)
  const W = r1 + 40;
  const p = (a) => `${(c2[0] + W * Math.cos(rad(a))).toFixed(1)},${(c2[1] + W * Math.sin(rad(a))).toFixed(1)}`;
  const wedge = `M${c2[0]},${c2[1]} L${p(wedgeFrom)} A${W} ${W} 0 0 1 ${p(wedgeTo)} Z`;
  const body = baseY
    ? `<path d="M${C - Math.sqrt(R * R - (baseY - C) ** 2)},${baseY} A${R} ${R} 0 1 1 ${C + Math.sqrt(R * R - (baseY - C) ** 2)},${baseY} Z" fill="white"/>`
    : `<circle cx="${C}" cy="${C}" r="${R}" fill="white"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 248 248" width="248" height="248">
<defs><mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="248" height="248">
<rect width="248" height="248" fill="black"/>
${body}
<circle cx="${c1[0]}" cy="${c1[1]}" r="${r1}" fill="black"/>
<path d="${wedge}" fill="white"/>
<circle cx="${c2[0]}" cy="${c2[1]}" r="${r2}" fill="white"/>
${baseY ? `<rect x="0" y="${baseY}" width="248" height="${248 - baseY}" fill="black"/>` : `<rect width="248" height="248" fill="black" mask="url(#outside)"/>`}
</mask>
<mask id="outside" maskUnits="userSpaceOnUse" x="0" y="0" width="248" height="248"><rect width="248" height="248" fill="white"/><circle cx="${C}" cy="${C}" r="${R}" fill="black"/></mask>
</defs>
<clipPath id="clip">${baseY
  ? `<path d="M${C - Math.sqrt(R * R - (baseY - C) ** 2)},${baseY} A${R} ${R} 0 1 1 ${C + Math.sqrt(R * R - (baseY - C) ** 2)},${baseY} Z"/>`
  : `<circle cx="${C}" cy="${C}" r="${R}"/>`}</clipPath>
<rect width="248" height="248" fill="${BLUE}" mask="url(#m)" clip-path="url(#clip)"/>
</svg>`;
}

// T1: full disc; the curl's big circle pokes through the bottom rim, so the spiral opens to the outside.
writeFileSync("t1.svg", svg({ c1: [146, 186], r1: 66, c2: [171, 205], r2: 39, wedgeFrom: 8, wedgeTo: 100 }));
// T2: disc with a flat base (like the reference); the spiral opens through the base.
writeFileSync("t2.svg", svg({ baseY: 222, c1: [148, 166], r1: 60, c2: [170, 186], r2: 35, wedgeFrom: 8, wedgeTo: 100 }));
console.log("ok");
