// Distance and nearest-spot helpers. Pure functions, used by the phone side service
// (and by tools/spots tests). The watch only uses isFreshFix.

const R_KM = 6371;
const rad = (d) => (d * Math.PI) / 180;

export function distanceKm(lat1, lon1, lat2, lon2) {
  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R_KM * Math.asin(Math.sqrt(a));
}

// The n spots closest to (lat, lon), nearest first, each with a rounded distanceKm.
export function nearestSpots(spots, lat, lon, n = 1) {
  return spots
    .map((s) => ({ ...s, distanceKm: distanceKm(lat, lon, s.lat, s.lon) }))
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, n)
    .map((s) => ({ ...s, distanceKm: Math.round(s.distanceKm) }));
}

export function isValidLocation(loc) {
  return (
    loc != null &&
    typeof loc.lat === "number" &&
    typeof loc.lon === "number" &&
    Math.abs(loc.lat) <= 90 &&
    Math.abs(loc.lon) <= 180 &&
    !(loc.lat === 0 && loc.lon === 0)
  );
}

// A GPS fix older than this may be from before a trip (see app-side/locate.js).
export const MAX_FIX_AGE_MIN = 12 * 60;
export const isFreshFix = (ageMin) => Number.isFinite(ageMin) && ageMin >= 0 && ageMin <= MAX_FIX_AGE_MIN;
