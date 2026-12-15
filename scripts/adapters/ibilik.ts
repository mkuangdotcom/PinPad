import * as cheerio from "cheerio";
import type { Listing, RoomType } from "../../lib/types";
import { offsetAreaPin } from "../../lib/area-pin";
import { fetchText } from "../lib/http";
import { extractGender, extractMinTerm } from "../lib/extract";
import { normalizePhoneMY } from "../../lib/contact";
import { SourceError, type ListingLink, type SourceAdapter } from "../lib/source";

const BASE = "https://www.ibilik.com";
const PHOTO = /^https:\/\/(?:assets-prod|legacy-assets)\.ibilik\.com\/[^\s"',)\\]+\.(?:jpe?g|png|webp)$/i;

export function parseIBilikListingPage(html: string) {
  const $ = cheerio.load(html);
  const links = new Map<string, ListingLink>();
  $('a[href^="/room-rentals/"]').each((_, el) => {
    const href = $(el).attr("href") ?? "";
    const m = href.match(/^\/room-rentals\/([0-9a-f-]{36})\//);
    if (m) links.set(m[1], { url: `${BASE}${href}`, sourceId: m[1] });
  });
  if (!links.size) {
    if ($("body").text().includes("No rentals available")) return { links: [], itemCount: 0 };
    throw new SourceError("no recognizable listing links in HTML");
  }
  return { links: [...links.values()], itemCount: links.size };
}

type ProductData = {
  "@type"?: string | string[];
  name?: string;
  image?: unknown;
  address?: { addressLocality?: string };
  geo?: { latitude?: number | string; longitude?: number | string };
  offers?: { priceSpecification?: { price?: number | string; unitCode?: string } };
};

const roomTypes: Record<string, RoomType> = { MASTER: "master", MEDIUM: "medium", MIDDLE: "medium", SINGLE: "small", SMALL: "small" };

export function parseIBilikDetail(html: string, url: string, sourceId: string): Listing | null {
  const $ = cheerio.load(html);
  const product = $('script[type="application/ld+json"]').toArray()
    .map((script) => {
      try {
        return JSON.parse($(script).text()) as ProductData;
      } catch {
        return null;
      }
    })
    .find((entry) => {
      const type = entry?.["@type"];
      return Array.isArray(type) ? type.includes("Accommodation") : type === "Accommodation";
    });
  const title = product?.name?.trim() || $("h1").first().text().trim();
  const spec = product?.offers?.priceSpecification;
  const priceRm = Number(spec?.price);
  let lat = Number(product?.geo?.latitude);
  let lng = Number(product?.geo?.longitude);
  if (!title || spec?.unitCode !== "MON" || !Number.isFinite(priceRm) || priceRm <= 0) return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < 0.8 || lat > 7.5) return null;

  // The listing record beside the map pin states whether the advertiser gave an
  // address. Without one, iBilik places the pin at the centre of the area.
  const record = html.match(/longitude:(-?\d+(?:\.\d+)?),latitude:(-?\d+(?:\.\d+)?),address:(null|"([^"\\]{1,200})")/);
  const areaOnly = !record?.[4]?.trim();
  if (areaOnly) ({ lat, lng } = offsetAreaPin({ lat, lng }, sourceId));

  const images = Array.isArray(product?.image) ? product.image : [product?.image];
  const photos = [...new Set(images.filter((src): src is string => typeof src === "string" && PHOTO.test(src)))].slice(0, 8);
  const area = product?.address?.addressLocality?.trim() || null;
  const owner = html.match(/(?:ownerProfile|agentProfile):\$R\[\d+\]=\{id:"[^"]+",fullName:"([^"\\]{1,60})"/);
  const wa = $('a[href^="https://wa.me/"]').first().attr("href")?.match(/^https:\/\/wa\.me\/(\+?\d{8,15})/);
  const roomKind = html.match(/roomType:"([A-Z]+)"/)?.[1];
  const studio = /isStudio:!0/.test(html);
  const now = new Date().toISOString();

  return {
    id: `ibilik_${sourceId}`,
    source: "ibilik",
    sourceId,
    url,
    title,
    priceRm,
    roomType: studio ? "studio" : (roomKind && roomTypes[roomKind]) || guessRoomType(title),
    propertyName: guessPropertyName(title),
    area,
    address: areaOnly ? null : record![4].trim(),
    lat,
    lng,
    pinPrecision: areaOnly ? "area" : null,
    photos,
    furnished: /fully\s?furnish/i.test(html) ? "Fully furnished" : /partial(ly)?\s?furnish/i.test(html) ? "Partially furnished" : null,
    availableFrom: null,
    gender: extractGender(title),
    minTermMonths: extractMinTerm(title),
    phone: normalizePhoneMY(wa?.[1]),
    contactName: owner?.[1]?.trim() || null,
    notes: areaOnly ? `Pin is approximate (${area ?? "area"} area — the ad gives no address).` : null,
    firstSeen: now,
    lastSeen: now,
    isActive: true,
  };
}

export const ibilik: SourceAdapter = {
  name: "ibilik",

  async listPage(area, page) {
    const url = `${BASE}/locations/malaysia/${area}/search?sort=most-recent${page > 1 ? `&page=${page}` : ""}`;
    return parseIBilikListingPage(await fetchText(url));
  },

  async fetchDetail(url, sourceId) {
    return parseIBilikDetail(await fetchText(url), url, sourceId);
  },
};

function guessRoomType(title: string): RoomType {
  const t = title.toLowerCase();
  if (/\bmaster\b/.test(t)) return "master";
  if (/\b(middle|medium|tengah)\b/.test(t)) return "medium";
  if (/\b(small|kecil)\b/.test(t) || /\bsingle\s*(bed)?room\b/.test(t) || /\bsingle room\b/.test(t)) return "small";
  if (/\bstudio\b/.test(t)) return "studio";
  if (/\b(whole|entire)\s*(unit|house|apartment|condo)\b/.test(t)) return "unit";
  return "unknown";
}

/** Condo/taman name often follows "at/in/@" in iBilik titles. */
function guessPropertyName(title: string): string | null {
  const m = title.match(/(?:\bat\b|\bin\b|@)\s*([A-Z][\w' ]{3,40}?)(?:\s*[,|–—-]|\s*$)/);
  return m ? m[1].trim() : null;
}
