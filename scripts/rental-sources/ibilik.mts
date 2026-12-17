import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { inArea } from "../../atlas/lib/bounds.mjs";
import { isPublisherPhoto, PHONE_LIKE, validateRentalSources } from "../../atlas/lib/rental-sources.mjs";
import type { Listing } from "../../lib/types";
import { ibilik } from "../adapters/ibilik";
import { DETAIL_REFRESH_HOURS, IBILIK_AREAS, MAX_PAGES_PER_AREA } from "../config";
import type { SourceAdapter } from "../lib/source";
import { writeListingSnapshot } from "./write-snapshot.mjs";

const publisher = "iBilik";
const types = {
  master: "Master room", medium: "Medium room", small: "Small room",
  studio: "Studio", unit: "Whole unit", unknown: "Rental",
};

type Home = {
  id: string;
  kind: "listing";
  name: string;
  area: string;
  type: string;
  price: number;
  lng: number;
  lat: number;
  source: { name: "iBilik"; url: string };
  locationPrecision: "area" | "publisher";
  priceBasis: string;
  photos?: string[];
  photoScope?: "listing";
};

function clip(text: string) {
  const plain = text.replace(new RegExp(PHONE_LIKE.source, "g"), "")
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim();
  const chars = Array.from(plain);
  return chars.length > 120 ? chars.slice(0, 119).join("").trimEnd() + "…" : plain;
}

function atlasListing(row: Listing): Home | null {
  if (typeof row.url !== "string" || !row.url) return null;
  if (!Number.isFinite(row.lat) || !Number.isFinite(row.lng) || Math.abs(row.lat) > 90 || Math.abs(row.lng) > 180)
    throw Error("Invalid iBilik map pin");
  if (!inArea(row)) return null;
  const photos = [...new Set(row.photos.filter((url) => isPublisherPhoto(publisher, url)))].slice(0, 6);
  const area = clip(row.area || "") || "Klang Valley";
  const type = types[row.roomType];
  return {
    id: "ibilik-" + row.sourceId,
    kind: "listing",
    name: clip(row.title) || `${type} in ${area}`,
    area,
    type,
    price: row.priceRm,
    lng: row.lng,
    lat: row.lat,
    source: { name: publisher, url: row.url },
    locationPrecision: row.pinPrecision === "area" ? "area" : "publisher",
    priceBasis: "Advertised monthly rent",
    ...(photos.length ? { photos, photoScope: "listing" } : {}),
  };
}

async function recentHomes(output: string) {
  const recent = new Map<string, Home>();
  let previous: { checkedAt: string; homes: Home[] };
  try {
    previous = validateRentalSources(JSON.parse(await readFile(output, "utf8")), "listing");
  } catch {
    return recent;
  }
  const age = Date.now() - Date.parse(previous.checkedAt);
  if (age < 0 || age >= DETAIL_REFRESH_HOURS * 3600_000) return recent;
  for (const home of previous.homes) if (home.source.name === publisher) recent.set(home.source.url, home);
  return recent;
}

export async function refreshIBilik(
  output: string,
  adapter: SourceAdapter = ibilik,
  areas: readonly string[] = IBILIK_AREAS,
) {
  const homes = new Map<string, Home>();
  const recent = await recentHomes(output);
  let reused = 0;
  try {
    for (const area of areas) {
      const seenHere = new Set<string>();
      for (let page = 1; page <= MAX_PAGES_PER_AREA; page++) {
        const { links, itemCount } = await adapter.listPage(area, page);
        if (!itemCount || (links.length > 0 && links.every((link) => seenHere.has(link.sourceId)))) break;
        for (const { sourceId, url } of links) {
          seenHere.add(sourceId);
          const known = recent.get(url);
          if (known) {
            reused++;
            homes.set(sourceId, known);
            continue;
          }
          const row = await adapter.fetchDetail(url, sourceId);
          if (!row || row === "excluded") {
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
  return { snapshot, reused };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const { values } = parseArgs({ options: { output: { type: "string", default: ".data/rental-sources/ibilik.json" } } });
    const { snapshot, reused } = await refreshIBilik(values.output);
    console.log(`iBilik: ${snapshot.homes.length} listings checked at ${snapshot.checkedAt}`
      + (reused ? `, ${reused} reused from the last ${DETAIL_REFRESH_HOURS} hours` : ""));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
