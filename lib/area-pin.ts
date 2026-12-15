import type { Listing } from "./types";

const JITTER_DEG = 0.0022; // ~±250 m, so area-centroid pins don't stack

/** Deterministic per-listing offset so stacked centroid pins spread out. */
export function offsetAreaPin(centre: { lat: number; lng: number }, sourceId: string) {
  let h = 2166136261;
  for (const c of sourceId) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const a = ((h >>> 0) % 1000) / 1000;
  const b = (((h >>> 10) >>> 0) % 1000) / 1000;
  return { lat: centre.lat + (a - 0.5) * 2 * JITTER_DEG, lng: centre.lng + (b - 0.5) * 2 * JITTER_DEG };
}

/**
 * The source placed this pin at an area centre, so a station walk from it would be misleading.
 * Mudah publishes no coordinates at all, so its saved pins count as area pins until moved by hand.
 */
export function hasAreaOnlyPin(listing: Pick<Listing, "pinPrecision" | "source">) {
  return listing.pinPrecision === "area" || (listing.source === "mudah" && listing.pinPrecision !== "manual");
}
