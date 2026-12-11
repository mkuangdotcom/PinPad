import { createHash, randomUUID } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { load, type CheerioAPI } from "cheerio";
import { isPublisherPhoto, validateRentalSources } from "../../atlas/lib/rental-sources.mjs";
import { REQUEST_DELAY_MS } from "../config";

const origin = "https://www.belive.asia";
const buildings = [
  "/our-rooms/malaysia/neu-suites",
  "/our-rooms/semarak/platinum-splendor",
  "/our-rooms/ampang/astoria-ampang",
];
const offerPath = /^\/booking(?:-v2)?\/[A-Za-z0-9_-]+$/;
const pickerPrefix = "Book now: choose a ";
const unavailable = /^(?:Free from .+|Not available|Unavailable|Booked|Join waitlist)$/i;
const priceBasis = "Advertised starting monthly price, including charges. Rent varies with the tenancy term.";

type Building = {
  "@type"?: string;
  name?: string;
  url?: string;
  address?: { addressLocality?: string; addressCountry?: string };
  geo?: { latitude?: number | string; longitude?: number | string };
  image?: unknown;
};

type Home = {
  id: string;
  kind: "listing";
  name: string;
  area: string;
  type: "Room" | "Studio";
  price: number;
  lng: number;
  lat: number;
  source: { name: "BeLive"; url: string };
  priceBasis: string;
  locationPrecision: "development";
  photos?: string[];
  photoScope?: "room-type" | "building";
};

type Choice = { href: string; price: string; status: string; gender?: string };

function readRoomPickers($: CheerioAPI, condo: string) {
  const pickers = new Map<string, Choice[]>();

  function visit(value: unknown) {
    if (value === null || typeof value !== "object") return;
    const props = value as Record<string, unknown>;
    if (props.condo === condo && typeof props.roomWords === "string" && Array.isArray(props.choices)) {
      const choices = props.choices.map((choice: Partial<Choice> | null) => {
        if (typeof choice?.href !== "string" || typeof choice.price !== "string" || typeof choice.status !== "string") {
          throw new Error(`Invalid BeLive room picker choice for ${condo}`);
        }
        // These two labels are shown on the public room-choice buttons.
        const gender = choice.gender === "female" || choice.gender === "male" ? choice.gender : undefined;
        return { href: choice.href, price: choice.price, status: choice.status, gender };
      });
      const previous = pickers.get(props.roomWords);
      if (previous && !isDeepStrictEqual(previous, choices)) throw new Error(`Conflicting BeLive room picker for ${condo}`);
      pickers.set(props.roomWords, choices);
      return;
    }
    Object.values(props).forEach(visit);
  }

  // The public room-picker buttons render these choices from the page's inline Next flight data.
  const flight = $("script").toArray().flatMap((element) => {
    const push = /^self\.__next_f\.push\((.+)\);?$/.exec($(element).text().trim());
    if (!push) return [];
    const chunk: unknown = JSON.parse(push[1]);
    return Array.isArray(chunk) && chunk[0] === 1 && typeof chunk[1] === "string" ? [chunk[1]] : [];
  }).join("");
  for (const line of flight.split("\n")) {
    const row = /^[\da-f]+:(\[.*)$/i.exec(line);
    if (row && line.includes('"choices":[')) visit(JSON.parse(row[1]));
  }
  return pickers;
}

function monthlyRent(text: string, expected: RegExp, url: string) {
  const match = expected.exec(text);
  const price = match ? Number(match[1].replaceAll(",", "")) : NaN;
  if (!Number.isFinite(price) || price <= 0) throw new Error(`Unrecognized BeLive monthly rent at ${url}`);
  return price;
}

function roomPhotoUrl(src?: string) {
  if (!src || !URL.canParse(src, origin)) return null;
  const image = new URL(src, origin);
  const original = image.origin === origin && image.pathname === "/_next/image"
    ? image.searchParams.get("url")
    : src;
  return original && isPublisherPhoto("BeLive", original) ? original : null;
}

export function parseBuilding(html: string, url: string): Home[] {
  const $ = load(html);
  const building = $('script[type="application/ld+json"]').toArray()
    .map((script) => JSON.parse($(script).text()) as Building | null)
    .find((entry) => entry?.["@type"] === "ApartmentComplex");
  const name = building?.name?.trim();
  const area = building?.address?.addressLocality?.trim();
  const lat = Number(building?.geo?.latitude);
  const lng = Number(building?.geo?.longitude);
  if (!name || !area || building?.url !== url || building.address?.addressCountry !== "MY" ||
      ![lat, lng].every(Number.isFinite)) {
    throw new Error(`Missing or invalid BeLive building data at ${url}`);
  }

  const roomSection = $("section#rooms");
  const headings = roomSection.find("h3").toArray();
  if (!/Prices are per month and include charges/i.test(roomSection.text()) || headings.length === 0) {
    throw new Error(`Missing BeLive room cards or monthly price basis at ${url}`);
  }

  const condo = new URL(url).pathname.split("/").at(-1) ?? "";
  const pickers = roomSection.find(`button[aria-label^="${pickerPrefix}"]`).length ? readRoomPickers($, condo) : undefined;
  const location = { area, lng, lat };
  const homes: Home[] = [];
  const buildingImages: unknown[] = Array.isArray(building.image) ? building.image : [building.image];
  const propertyPhoto = buildingImages.find((image): image is string => isPublisherPhoto("BeLive", image));
  function addOffer(roomName: string, href: string, price: number, roomPhotos: string[]) {
    const offer = new URL(href, url);
    if (offer.origin !== origin || !offerPath.test(offer.pathname) || offer.search || offer.hash) {
      throw new Error(`Missing or unrecognized direct BeLive offer at ${url}`);
    }
    homes.push({
      id: `belive-${createHash("sha256").update(offer.pathname).digest("hex").slice(0, 24)}`,
      kind: "listing",
      name: `${name} · ${roomName}`,
      ...location,
      type: /^Studio\b/i.test(roomName) ? "Studio" : "Room",
      price,
      source: { name: "BeLive", url: offer.href },
      priceBasis,
      locationPrecision: "development",
      ...(roomPhotos.length ? { photos: roomPhotos, photoScope: "room-type" as const }
        : propertyPhoto ? { photos: [propertyPhoto], photoScope: "building" as const } : {}),
    });
  }

  for (const heading of headings) {
    const roomName = $(heading).text().trim();
    const card = $(heading).parentsUntil("#rooms").filter((_, element) => {
      const candidate = $(element);
      return candidate.find("h3").length === 1 && candidate.find("p").length === 1;
    }).last();
    const roomPhotos = [...new Set(card.find("img[src]").toArray()
      .map((image) => roomPhotoUrl($(image).attr("src")))
      .filter((photo): photo is string => photo !== null))].slice(0, 8);
    const status = card.find("p > span").first().text().trim();
    if (unavailable.test(status)) continue;
    if (!roomName || status !== "Available now") {
      throw new Error(`Unrecognized BeLive room availability at ${url}`);
    }

    const picker = card.find(`button[aria-label^="${pickerPrefix}"]`);
    const roomWords = picker.attr("aria-label")?.slice(pickerPrefix.length);
    if (picker.length === 1 && roomWords) {
      const choices = pickers?.get(roomWords);
      if (!choices?.some((choice) => choice.status === "Available now")) {
        throw new Error(`Missing available BeLive room picker choices at ${url}`);
      }
      for (const choice of choices) {
        if (unavailable.test(choice.status)) continue;
        if (choice.status !== "Available now") throw new Error(`Unrecognized BeLive room availability at ${url}`);
        const price = monthlyRent(choice.price, /^RM\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{2})?)$/i, url);
        const label = choice.gender ? roomName + " (" + choice.gender + "-only unit)" : roomName;
        addOffer(label, choice.href, price, roomPhotos);
      }
      continue;
    }

    const booking = card.find('a[aria-label="Book now"]');
    const href = booking.attr("href");
    if (!href && booking.length === 0 && card.find('button[aria-label="Book now"]').length === 1) continue;
    if (booking.length !== 1 || !href) {
      throw new Error(`Missing or unrecognized direct BeLive offer at ${url}`);
    }

    const amount = card.find("p > span > span").toArray()
      .map((part) => $(part).text().trim()).join(" ");
    const price = monthlyRent(amount, /^from RM\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{2})?)\s*\/\s*month$/i, url);
    addOffer(roomName, href, price, roomPhotos);
  }
  return homes;
}

export async function refreshBeLive(
  output: string,
  fetchPage: (url: string) => Promise<string>,
  paths: readonly string[] = buildings,
) {
  const homes = new Map<string, Home>();
  for (const path of paths) {
    const url = `${origin}${path}`;
    for (const home of parseBuilding(await fetchPage(url), url)) {
      const existing = homes.get(home.id);
      if (existing && !isDeepStrictEqual(existing, home)) {
        throw new Error(`Conflicting BeLive offer at ${url}`);
      }
      homes.set(home.id, home);
    }
  }
  const snapshot = { schemaVersion: 1, checkedAt: new Date().toISOString(), homes: [...homes.values()] };
  validateRentalSources(snapshot, "listing");
  const target = resolve(output);
  await mkdir(dirname(target), { recursive: true });
  const temporary = `${target}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, `${JSON.stringify(snapshot, null, 2)}\n`, { mode: 0o600, flag: "wx" });
    await rename(temporary, target);
  } finally {
    await rm(temporary, { force: true });
  }
  return snapshot;
}

async function main() {
  const { values } = parseArgs({ options: { output: { type: "string", default: ".data/rental-sources/belive.json" } } });
  let previousRequest = 0;
  const snapshot = await refreshBeLive(values.output, async (url) => {
    const wait = previousRequest + REQUEST_DELAY_MS + Math.random() * 600 - Date.now();
    if (wait > 0) await sleep(wait);
    previousRequest = Date.now();
    const response = await fetch(url, {
      headers: { accept: "text/html", "accept-language": "en" },
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`BeLive HTTP ${response.status} for ${url}`);
    return response.text();
  });
  console.log(`BeLive: ${snapshot.homes.length} available offers checked at ${snapshot.checkedAt}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
