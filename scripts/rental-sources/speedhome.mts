import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { inArea } from "../../atlas/lib/bounds.mjs";
import { isPublisherPhoto, malaysiaDay } from "../../atlas/lib/rental-sources.mjs";
import type { Listing } from "../../lib/types";
import { speedhome } from "../adapters/speedhome";
import { MAX_PAGES_PER_AREA, SPEEDHOME_AREAS } from "../config";
import type { SourceAdapter } from "../lib/source";
import { writeListingSnapshot } from "./write-snapshot.mjs";

const publisher = "SpeedHome";
const types = {
  master: "Master room", medium: "Medium room", small: "Small room",
  studio: "Studio", unit: "Whole unit", unknown: "Rental",
};

function atlasListing(row: Listing, today: string) {
  if (!Number.isFinite(row.lat) || !Number.isFinite(row.lng) || Math.abs(row.lat) > 90 || Math.abs(row.lng) > 180)
    throw Error("Invalid SpeedHome map pin");
  if (!inArea(row)) return null;
  const photos = [...new Set(row.photos.filter((url) => isPublisherPhoto(publisher, url)))].slice(0, 6);
  return {
    id: "speedhome-" + row.sourceId,
    kind: "listing",
    name: row.title.trim(),
    area: row.area?.trim() || "Klang Valley",
    type: types[row.roomType],
    price: row.priceRm,
    lng: row.lng,
    lat: row.lat,
    source: { name: publisher, url: row.url },
    locationPrecision: "publisher",
    priceBasis: "Advertised monthly rent",
    ...(row.availableFrom && row.availableFrom > today ? { availableFrom: row.availableFrom } : {}),
    ...(photos.length ? { photos, photoScope: "listing" } : {}),
  };
}

export async function refreshSpeedHome(output: string, adapter: SourceAdapter = speedhome) {
  const homes = new Map<string, NonNullable<ReturnType<typeof atlasListing>>>();
  const today = malaysiaDay();
  try {
    for (const area of SPEEDHOME_AREAS) {
      const seenHere = new Set<string>();
      for (let page = 1; page <= MAX_PAGES_PER_AREA; page++) {
        const { links, itemCount, malformedCount } = await adapter.listPage(area, page);
        if (malformedCount) throw Error("SpeedHome directory contains an unrecognised listing or original link");
        if (!itemCount || (links.length > 0 && links.every((link) => seenHere.has(link.sourceId)))) break;
        for (const { sourceId, url } of links) {
          seenHere.add(sourceId);
          const row = await adapter.fetchDetail(url, sourceId);
          if (!row || row === "excluded") throw Error("SpeedHome listing details could not be read");
          const home = atlasListing(row, today);
          if (home) homes.set(sourceId, home);
          else homes.delete(sourceId);
        }
      }
    }
  } finally {
    await adapter.close?.();
  }
  const snapshot = { schemaVersion: 1, checkedAt: new Date().toISOString(), homes: [...homes.values()] };
  await writeListingSnapshot(output, snapshot);
  return snapshot;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const { values } = parseArgs({ options: { output: { type: "string", default: ".data/rental-sources/speedhome.json" } } });
    const snapshot = await refreshSpeedHome(values.output);
    console.log(`SpeedHome: ${snapshot.homes.length} listings checked at ${snapshot.checkedAt}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
