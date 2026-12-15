// Which spots the watch can switch between, and in what order. Used by the side service.
// Settings storage (written by setting/index.js, read by app-side):
//   savedSpots:  JSON array of catalogue ids, e.g. ["scheveningen","zandvoort"]
//   customSpots: JSON array of { id, name, lat, lon, facing } added by hand
import { SPOTS } from "./spots.js";
import { distanceKm, isValidLocation } from "./geo.js";

export const SAVED_KEY = "savedSpots";
export const CUSTOM_KEY = "customSpots";
export const DEFAULT_SPOT_ID = "scheveningen";
export const MAX_LIST = 8;

export function parseList(raw) {
  try {
    const v = raw ? JSON.parse(raw) : [];
    return Array.isArray(v) ? v : [];
  } catch (e) {
    return [];
  }
}

export function validCustom(s) {
  return (
    s && typeof s.name === "string" && s.name.trim() &&
    Number.isFinite(s.lat) && Math.abs(s.lat) <= 90 &&
    Number.isFinite(s.lon) && Math.abs(s.lon) <= 180 &&
    Number.isFinite(s.facing)
  );
}

// The user's own spots: saved catalogue spots plus custom ones, in that order.
export function userSpots(savedIds, customs) {
  const byId = {};
  for (const s of SPOTS) byId[s.id] = s;
  const saved = savedIds.map((id) => byId[id]).filter(Boolean);
  return [...saved, ...customs.filter(validCustom).map((s) => ({ ...s, custom: true }))];
}

// The watch's spot list:
// - with a location: the nearest spot overall (catalogue + own spots) first, then the
//   user's own spots by distance;
// - without one: the user's own spots in saved order, or the default spot.
// Each entry gets distanceKm (rounded) when a location is known.
export function spotList(savedIds, customs, loc) {
  const own = userSpots(savedIds, customs);
  if (!isValidLocation(loc)) {
    const list = own.length ? own : SPOTS.filter((s) => s.id === DEFAULT_SPOT_ID);
    return list.slice(0, MAX_LIST).map((s) => ({ ...s, distanceKm: null }));
  }
  const withKm = (s) => ({ ...s, distanceKm: Math.round(distanceKm(loc.lat, loc.lon, s.lat, s.lon)) });
  const all = [...SPOTS, ...own.filter((s) => s.custom)].map(withKm);
  const nearest = all.reduce((a, b) => (b.distanceKm < a.distanceKm ? b : a));
  const rest = own
    .filter((s) => s.id !== nearest.id)
    .map(withKm)
    .sort((a, b) => a.distanceKm - b.distanceKm);
  return [nearest, ...rest].slice(0, MAX_LIST);
}
