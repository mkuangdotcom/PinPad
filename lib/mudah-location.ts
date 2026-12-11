import type { Listing } from "./types";

export function isCityOnlyMudahArea(area: string | null) {
  return /^(?:kl(?: city)?|kuala lumpur(?: city)?)$/i.test(area?.trim() ?? "");
}

const JITTER_DEG = 0.0022; // ~±250 m, so area-centroid pins don't stack

/** Deterministic per-listing offset so stacked centroid pins spread out. */
export function offsetMudahPin(centre: { lat: number; lng: number }, sourceId: string) {
  let h = 2166136261;
  for (const c of sourceId) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const a = ((h >>> 0) % 1000) / 1000;
  const b = (((h >>> 10) >>> 0) % 1000) / 1000;
  return { lat: centre.lat + (a - 0.5) * 2 * JITTER_DEG, lng: centre.lng + (b - 0.5) * 2 * JITTER_DEG };
}

// Earlier imports geocoded “KL City, Kuala Lumpur” to the National Sports
// Council office in Bukit Jalil (OSM node 9924537177). Recover that specific
// generated pin so saved ads remain readable and manually corrected pins work.
export function hasUnverifiedMudahPin(listing: Pick<Listing, "source" | "sourceId" | "area" | "lat" | "lng" | "notes">) {
  if (listing.source !== "mudah" || !isCityOnlyMudahArea(listing.area)
    || !listing.notes?.startsWith("Pin is approximate")) return false;
  const oldPin = offsetMudahPin({ lat: 3.0526957, lng: 101.6925096 }, listing.sourceId);
  return Math.abs(listing.lat - oldPin.lat) < 0.00001 && Math.abs(listing.lng - oldPin.lng) < 0.00001;
}
