import { walkMinutesEstimate } from "../../lib/geo";
import { hasAreaPin } from "./rental-sources.mjs";

/** A destination walk is offered only while the estimate stays within this. */
export const DESTINATION_WALK_LIMIT = 30;
export type WalkTarget = "station" | "destination";

export function listingWalk(
  home: { lat: number; lng: number; locationPrecision?: string } | null | undefined,
  destination: { lat: number; lng: number } | null | undefined,
  chosen?: string | null,
) {
  if (!home || !destination || hasAreaPin(home)) return null;
  const destMin = walkMinutesEstimate(home.lat, home.lng, destination.lat, destination.lng);
  const canSwitch = destMin <= DESTINATION_WALK_LIMIT;
  const target: WalkTarget = canSwitch && chosen === "destination" ? "destination" : "station";
  return { canSwitch, target, destMin };
}
