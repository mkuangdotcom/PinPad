import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { load } from "cheerio";
import { inArea } from "../../atlas/lib/bounds.mjs";
import { isPublisherPhoto } from "../../atlas/lib/rental-sources.mjs";
import { MAX_PAGES_PER_AREA, REQUEST_DELAY_MS, USER_AGENT } from "../config";
import { writeListingSnapshot } from "./write-snapshot.mjs";

const origin = "https://roomz.asia";
const publisher = "Roomz";
const kinds = ["room", "property"] as const;
type Kind = (typeof kinds)[number];

type Location = { name: string; lat: number; lng: number };
export const ROOMZ_LOCATIONS: readonly Location[] = [{ name: "Bukit Jalil, WP Kuala Lumpur", lat: 3.058, lng: 101.678 }];

// Ads without a linked Roomz building can carry a geocoder fallback, such as the
// Kuala Lumpur city centroid, instead of the home's position.
const UNLINKED_PIN_MAX_KM = 3;

function kmBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const rad = Math.PI / 180;
  const x = (b.lng - a.lng) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  return Math.hypot(x, (b.lat - a.lat) * rad) * 6371;
}

const listingPath = /^\/my\/rent\/(room|property)\/([a-z]{6})\/[^/?#]+$/;
const roomTypes = /^(Master|Middle|Single|Small|Medium|Queen|Studio|Soho)\s+Room$/i;
const priceBasis = "Advertised monthly rent";

type Home = {
  id: string;
  kind: "listing";
  name: string;
  area: string;
  type: string;
  price: number;
  lng: number;
  lat: number;
  source: { name: "Roomz"; url: string };
  locationPrecision: "publisher";
  priceBasis: string;
  photos?: string[];
  photoScope?: "listing";
};

export function searchUrl(kind: Kind, location: string, page: number) {
  return `${origin}/my/rent/${kind}/search?location=${encodeURIComponent(location)}`
    + (page > 1 ? `&page=${page}` : "");
}

export function parseSearchPage(html: string, kind: Kind) {
  const $ = load(html);
  const links = new Map<string, string>();
  for (const element of $("a[href]").toArray()) {
    const href = $(element).attr("href") ?? "";
    if (!URL.canParse(href, origin)) continue;
    const url = new URL(href, origin);
    const match = listingPath.exec(url.pathname);
    if (url.origin !== origin || !match || match[1] !== kind) continue;
    links.set(match[2], origin + url.pathname);
  }
  const empty = new RegExp(`No ${kind === "room" ? "Room" : "Property"} Listings found`, "i").test($("body").text());
  if (!links.size && !empty) throw Error("Unrecognised Roomz search page");
  return [...links].map(([sourceId, url]) => ({ sourceId, url }));
}

// Inline map script values are single-quoted JavaScript strings.
function scriptString(script: string, key: string) {
  const match = new RegExp(`\\b${key}:\\s*'((?:[^'\\\\]|\\\\.)*)'`).exec(script);
  if (!match) return null;
  const json = match[1]
    .replace(/\\x([0-9a-fA-F]{2})/g, "\\u00$1")
    .replace(/\\0(?![0-9])/g, "\\u0000")
    .replace(/\\v/g, "\\u000b")
    .replace(/\\'/g, "'")
    .replace(/(?<!\\)"/g, '\\"')
    .replace(/[\u0000-\u001f]/g, " ");
  try {
    return JSON.parse(`"${json}"`) as string;
  } catch {
    return null;
  }
}

function feature(html: string, label: string) {
  const match = new RegExp(`<!-- ${label} -->\\s*<div[^>]*>[\\s\\S]*?<span[^>]*>([^<]+)</span>`).exec(html);
  return match ? load(match[1]).text().trim() : null;
}

function clip(text: string, length = 120) {
  const plain = text.replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim();
  return plain.length > length ? plain.slice(0, length - 1).trimEnd() + "…" : plain;
}

export function parseListing(html: string, url: string, sourceId: string, near: Location): Home | "unverified" | null {
  const kind = listingPath.exec(new URL(url).pathname)?.[1] as Kind | undefined;
  if (!kind) throw Error(`Unrecognised Roomz listing URL ${url}`);
  const $ = load(html);
  const headline = $("h1").first().text().trim();
  const coordinates = /const latitude = (-?\d+(?:\.\d+)?);\s*const longitude = (-?\d+(?:\.\d+)?);/.exec(html);
  const lat = Number(coordinates?.[1]);
  const lng = Number(coordinates?.[2]);
  const start = html.indexOf("<h1");
  const ends = ["Listing Features", "Nearby Listings"].map((marker) => html.indexOf(marker, start)).filter((at) => at > start);
  const header = start < 0 ? "" : html.slice(start, ends.length ? Math.min(...ends) : undefined);
  const price = /RM&nbsp;((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{2})?)\s*<span[^>]*>\/&nbsp;month<\/span>/.exec(header);
  const rent = Number(price?.[1].replaceAll(",", ""));
  if (!headline || !coordinates || ![lat, lng].every(Number.isFinite) || Math.abs(lat) > 90 || Math.abs(lng) > 180
    || !Number.isFinite(rent) || rent <= 0) {
    throw Error(`Missing Roomz headline, monthly rent or map pin at ${url}`);
  }
  if (feature(html, "Land Title") !== "For Residential") return null;
  const home = { lat, lng };
  if (!inArea(home)) return null;

  const mapScript = html.slice(html.indexOf("const latitude"), html.indexOf("const latitude") + 4000);
  const area = scriptString(mapScript, "city")?.trim() || "Klang Valley";
  const building = /poiData:\s*\{/.test(mapScript) ? scriptString(mapScript.slice(mapScript.search(/poiData:\s*\{/)), "name")?.trim() : null;
  if (!building && kmBetween(home, near) > UNLINKED_PIN_MAX_KM) return "unverified";
  const roomType = feature(html, "Room Type");
  const type = kind === "property" ? "Whole unit"
    : roomType && roomTypes.test(roomType) ? roomType[0] + roomType.slice(1).toLowerCase() : "Room";
  const photos = [...new Set($(`a[data-fancybox="${kind}-gallery"]`).toArray()
    .map((anchor) => $(anchor).attr("href"))
    .filter((photo) => isPublisherPhoto(publisher, photo)))].slice(0, 6) as string[];

  return {
    id: `roomz-${kind}-${sourceId}`,
    kind: "listing",
    name: building ? clip(`${building} · ${type}`) : clip(headline),
    area: clip(area, 80),
    type,
    price: rent,
    ...home,
    source: { name: publisher, url },
    locationPrecision: "publisher",
    priceBasis,
    ...(photos.length ? { photos, photoScope: "listing" as const } : {}),
  };
}

export async function refreshRoomz(
  output: string,
  fetchPage: (url: string) => Promise<string>,
  locations: readonly Location[] = ROOMZ_LOCATIONS,
  maxPages = MAX_PAGES_PER_AREA,
) {
  const homes = new Map<string, Home>();
  const read = new Set<string>();
  let unverified = 0;
  for (const location of locations) {
    for (const kind of kinds) {
      const seenHere = new Set<string>();
      for (let page = 1; page <= maxPages; page++) {
        const links = parseSearchPage(await fetchPage(searchUrl(kind, location.name, page)), kind);
        if (!links.length || links.every((link) => seenHere.has(link.sourceId))) break;
        for (const { sourceId, url } of links) {
          seenHere.add(sourceId);
          if (read.has(url)) continue;
          read.add(url);
          const home = parseListing(await fetchPage(url), url, sourceId, location);
          if (home === "unverified") unverified++;
          else if (home) homes.set(home.id, home);
        }
      }
    }
  }
  const snapshot = { schemaVersion: 1, checkedAt: new Date().toISOString(), homes: [...homes.values()] };
  await writeListingSnapshot(output, snapshot);
  return { snapshot, unverified };
}

async function main() {
  const { values } = parseArgs({ options: { output: { type: "string", default: ".data/rental-sources/roomz.json" } } });
  let previousRequest = 0;
  const { snapshot, unverified } = await refreshRoomz(values.output, async (url) => {
    const wait = previousRequest + REQUEST_DELAY_MS + Math.random() * 600 - Date.now();
    if (wait > 0) await sleep(wait);
    previousRequest = Date.now();
    const response = await fetch(url, {
      headers: { accept: "text/html", "accept-language": "en", "user-agent": USER_AGENT },
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw Error(`Roomz HTTP ${response.status} for ${url}`);
    return response.text();
  });
  console.log(`Roomz: ${snapshot.homes.length} listings checked at ${snapshot.checkedAt}`
    + (unverified ? `, ${unverified} skipped with an unverified map pin` : ""));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
