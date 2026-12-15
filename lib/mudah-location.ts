import type { Listing } from "./types";
import { offsetAreaPin } from "./area-pin";

export function isCityOnlyMudahArea(area: string | null) {
  return /^(?:kl(?: city)?|kuala lumpur(?: city)?)$/i.test(area?.trim() ?? "");
}

// Earlier imports geocoded “KL City, Kuala Lumpur” to the National Sports
// Council office in Bukit Jalil (OSM node 9924537177). Recover that specific
// generated pin so saved ads remain readable and manually corrected pins work.
export function hasUnverifiedMudahPin(listing: Pick<Listing, "source" | "sourceId" | "lat" | "lng">) {
  if (listing.source !== "mudah") return false;
  const oldPin = offsetAreaPin({ lat: 3.0526957, lng: 101.6925096 }, listing.sourceId);
  return Math.abs(listing.lat - oldPin.lat) < 0.00001 && Math.abs(listing.lng - oldPin.lng) < 0.00001;
}
