import raw from "../data/homes.json";

import catalogue from "../data/rental-sources.json";
import listings from "../data/listings-snapshot.json";
import { validateListingSnapshot, validateRentalSources } from "./rental-sources.mjs";

export type Home = Omit<(typeof raw.homes)[number], "photo"> & {
  photo?: string;
  photos?: string[];
  photoScope?: "room-type" | "building" | "notice" | "listing";
  source?: { name: string; url: string };
  kind?: "programme" | "listing";
  priceBasis?: string;
  locationPrecision?: "development" | "publisher" | "area";
  availableFrom?: string;
  closesOn?: string;
};

export function readRentalSources(): { checkedAt: string; homes: Home[] } {
  return validateRentalSources(catalogue, "programme");
}

export type ListingSnapshot = {
  scrapedAt: string;
  sources: { name: string; checkedAt: string; count: number }[];
  homes: Home[];
};

export function readListingSnapshot(): ListingSnapshot {
  const { scrapedAt, sources, homes } = validateListingSnapshot(listings);
  return { scrapedAt, sources, homes };
}
const homeFields = [
  "id",
  "name",
  "area",
  "type",
  "price",
  "lng",
  "lat",
  "photo",
];

function exactFields(object: object, fields: string[]) {
  return (
    Object.keys(object).length === fields.length &&
    fields.every((field) => Object.hasOwn(object, field))
  );
}

function isRoomPhoto(value: unknown) {
  return typeof value === "string" && /^assets\/rooms\/[a-z0-9-]+\.jpg$/.test(value);
}

// Reject unexpected fixture fields before Next serializes them into its static output.
export function readPublicSnapshot() {
  if (
    !exactFields(raw, ["schemaVersion", "sample", "cutoff", "homes"]) ||
    raw.schemaVersion !== 1 ||
    raw.sample !== true ||
    !/^\d{4}-\d{2}-\d{2}$/.test(raw.cutoff)
  ) {
    throw new Error("Unsupported public listing snapshot");
  }
  const ids = new Set<string>();
  const homes: Home[] = raw.homes;
  for (const home of homes) {
    const hasPhotos = Object.hasOwn(home, "photos");
    if (
      !exactFields(home, hasPhotos ? [...homeFields, "photos"] : homeFields) ||
      !/^[a-z0-9-]+$/.test(home.id) ||
      ids.has(home.id) ||
      ![home.lng, home.lat, home.price].every(Number.isFinite) ||
      home.price < 0 ||
      ![home.name, home.area, home.type].every(
        (value) => typeof value === "string" && value.trim(),
      ) ||
      !isRoomPhoto(home.photo) ||
      (hasPhotos && (!Array.isArray(home.photos) || !home.photos.every(isRoomPhoto)))
    ) {
      throw new Error("Invalid public home");
    }
    ids.add(home.id);
  }
  return { ...raw, homes };
}
