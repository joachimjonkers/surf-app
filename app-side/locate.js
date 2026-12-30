// Which location to use for "nearest spot". The watch's GPS is precise but slow, needs open
// sky, and its last fix can be from another country. Zepp OS gives the phone side no access to
// the phone's own location, so when the fix is old, the phone's internet (IP) address gives a
// rough one: usually the right region, sometimes off by a city or more.
import { distanceKm, isValidLocation, isFreshFix } from "../shared/geo.js";

// Free and keyless, 1000 lookups a day per IP address. Only the fields we need.
export const IP_URL = "https://ipwho.is/?fields=success,latitude,longitude,timezone.offset";
// An old fix this close to the rough location is still the better answer.
export const SAME_AREA_KM = 100;
const TIMEOUT_MS = 4000;

// The phone's UTC offset in seconds, e.g. 3600 for Belgium in winter.
export const phoneOffsetSec = (nowMs) => -new Date(nowMs).getTimezoneOffset() * 60;

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout")), ms);
    promise.then(
      (v) => { clearTimeout(t); resolve(v); },
      (e) => { clearTimeout(t); reject(e); }
    );
  });
}

// Resolves to { lat, lon } or null; never rejects.
export async function ipLocation(fetchFn, nowMs, offsetSec = phoneOffsetSec(nowMs)) {
  try {
    const r = await withTimeout(fetchFn({ url: IP_URL, method: "GET" }), TIMEOUT_MS);
    const b = typeof r.body === "string" ? JSON.parse(r.body) : r.body;
    const loc = { lat: b.latitude, lon: b.longitude };
    if (!b.success || !isValidLocation(loc)) return null;
    // Roaming data and VPNs surface in another country. The phone's clock follows the real
    // place, so a different time zone means the address is not where the phone is.
    if (!b.timezone || b.timezone.offset !== offsetSec) return null;
    return loc;
  } catch (e) {
    return null;
  }
}

// params: { lat, lon, ageMin } from the watch (all optional).
// src: "gps" = recent fix, or an old one the rough location agrees with; "ip" = rough
// location; "old" = old fix, nothing better available. null = no location at all.
export async function resolveLocation(params, fetchFn, nowMs, offsetSec) {
  const fix = isValidLocation(params) ? { lat: params.lat, lon: params.lon } : null;
  if (fix && isFreshFix(params.ageMin)) return { ...fix, src: "gps" };
  const ip = await ipLocation(fetchFn, nowMs, offsetSec);
  if (!ip) return fix && { ...fix, src: "old" };
  if (fix && distanceKm(fix.lat, fix.lon, ip.lat, ip.lon) <= SAME_AREA_KM) return { ...fix, src: "gps" };
  return { ...ip, src: "ip" };
}
