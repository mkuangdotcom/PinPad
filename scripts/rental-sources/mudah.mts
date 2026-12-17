import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { inArea } from "../../atlas/lib/bounds.mjs";
import { isPublisherPhoto, PHONE_LIKE } from "../../atlas/lib/rental-sources.mjs";
import type { Listing } from "../../lib/types";
import { mudah } from "../adapters/mudah";
import { MAX_PAGES_PER_AREA, MUDAH_AREAS } from "../config";
import type { SourceAdapter } from "../lib/source";
import { writeListingSnapshot } from "./write-snapshot.mjs";

const publisher = "Mudah";
const types = {
  master: "Master room", medium: "Medium room", small: "Small room",
  studio: "Studio", unit: "Whole unit", unknown: "Rental",
};
// Gender-filtered directories only annotate the private tracker. The atlas
// counts each ad once from the unfiltered KL and Selangor lists.
export const MUDAH_ATLAS_AREAS = MUDAH_AREAS.filter((area) => !area.includes("?"));

function clip(text: string) {
  const plain = text.replace(new RegExp(PHONE_LIKE.source, "g"), "")
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim();
  const chars = Array.from(plain);
  return chars.length > 120 ? chars.slice(0, 119).join("").trimEnd() + "…" : plain;
}

function atlasListing(row: Listing) {
  if (typeof row.url !== "string" || !row.url) return null;
  if (!Number.isFinite(row.lat) || !Number.isFinite(row.lng) || Math.abs(row.lat) > 90 || Math.abs(row.lng) > 180)
    throw Error("Invalid Mudah map pin");
  if (!inArea(row)) return null;
  const photos = [...new Set(row.photos.filter((url) => isPublisherPhoto(publisher, url)))].slice(0, 6);
  const area = clip(row.area || "") || "Klang Valley";
  const type = types[row.roomType];
  return {
    id: "mudah-" + row.sourceId,
    kind: "listing" as const,
    name: clip(row.title) || `${type} in ${area}`,
    area,
    type,
    price: row.priceRm,
    lng: row.lng,
    lat: row.lat,
    source: { name: publisher, url: row.url },
    locationPrecision: "area" as const,
    priceBasis: "Advertised monthly rent",
    ...(photos.length ? { photos, photoScope: "listing" as const } : {}),
  };
}

export async function refreshMudah(output: string, adapter: SourceAdapter = mudah) {
  const homes = new Map<string, NonNullable<ReturnType<typeof atlasListing>>>();
  try {
    for (const area of MUDAH_ATLAS_AREAS) {
      const seenHere = new Set<string>();
      for (let page = 1; page <= MAX_PAGES_PER_AREA; page++) {
        const { links, itemCount, malformedCount } = await adapter.listPage(area, page);
        if (malformedCount) throw Error("Mudah directory contains an unrecognised listing or original link");
        if (!itemCount || (links.length > 0 && links.every((link) => seenHere.has(link.sourceId)))) break;
        for (const { sourceId, url } of links) {
          seenHere.add(sourceId);
          const row = await adapter.fetchDetail(url, sourceId);
          if (row === "excluded" || !row) {
            homes.delete(sourceId);
            continue;
          }
          const home = atlasListing(row);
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
    const { values } = parseArgs({ options: { output: { type: "string", default: ".data/rental-sources/mudah.json" } } });
    const snapshot = await refreshMudah(values.output);
    console.log(`Mudah: ${snapshot.homes.length} listings checked at ${snapshot.checkedAt}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
