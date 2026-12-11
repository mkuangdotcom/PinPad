/**
 * mudah.my rooms-for-rent adapter. Mudah 403s plain HTTP, so list pages are
 * loaded through headless Chromium (Playwright, dynamically imported).
 *
 * Everything we need lives in the list page's __NEXT_DATA__ (40 ads/page), so
 * fetchDetail normally makes NO network request — it reads the cached list
 * entry. The one exception: ads whose phone is absent from both the list JSON
 * and the body text get a single detail-page fetch (capped per run), because
 * detail pages DO publish the structured phone that the site's UI hides
 * behind a click-to-reveal. The trade-off: mudah publishes no coordinates, so
 * pins are the listing's subarea centroid (geocoded once per area via
 * Nominatim, cached for the run) plus a small deterministic jitter; listings
 * are flagged approximate in notes.
 */
import type { Gender, RoomType } from "../../lib/types";
import { parseNextData, SourceError, type ListingLink, type SourceAdapter } from "../lib/source";
import { REQUEST_DELAY_MS, USER_AGENT, MUDAH_MAX_KM_FROM_CENTER } from "../config";
import { haversineMeters } from "../../lib/geo";
import { extractGender, extractMinTerm } from "../lib/extract";
import { normalizePhoneMY, phoneFromText } from "../../lib/contact";

const BASE = "https://www.mudah.my";
const GEO_CENTER = { lat: 3.14, lng: 101.69 }; // KL city — bounds the conurbation
const JITTER_DEG = 0.0022; // ~±250 m, so area-centroid pins don't stack

interface MudahAd {
  listId: number;
  subject: string;
  monthlyRent?: number;
  priceLabel?: string;
  subareaName?: string;
  regionName?: string;
  locationLabel?: string;
  adviewUrl: string;
  image?: string;
  extraImages?: string[];
  propertyTypeName?: string;
  imageBase?: string;
  phone?: string;
  phoneHidden?: boolean;
  name?: string;
  /** description text — present on apartments-condos ads, which lack `phone` */
  body?: string;
}

/* ------------------------- playwright session ------------------------- */

type PWPage = {
  goto(url: string, opts: object): Promise<{ status(): number } | null>;
  waitForTimeout(ms: number): Promise<void>;
  evaluate<T>(fn: () => T): Promise<T>;
};
let pagePromise: Promise<PWPage> | null = null;
let closeBrowser: (() => Promise<void>) | null = null;

async function getPage(): Promise<PWPage> {
  if (!pagePromise) {
    pagePromise = (async () => {
      const { chromium } = await import("playwright");
      const browser = await chromium.launch();
      closeBrowser = () => browser.close();
      const ctx = await browser.newContext({ userAgent: USER_AGENT, locale: "en-MY" });
      return (await ctx.newPage()) as unknown as PWPage;
    })();
  }
  return pagePromise;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const politePause = () => sleep(REQUEST_DELAY_MS + Math.random() * 600);

/* ----------------------------- geocoding ------------------------------ */

const geoCache = new Map<string, { lat: number; lng: number } | null>();
let lastGeocodeAt = 0;

async function geocodeArea(query: string): Promise<{ lat: number; lng: number } | null> {
  if (geoCache.has(query)) return geoCache.get(query)!;
  const wait = lastGeocodeAt + 1100 - Date.now(); // Nominatim: max 1 req/s
  if (wait > 0) await sleep(wait);
  lastGeocodeAt = Date.now();
  try {
    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.searchParams.set("q", query);
    url.searchParams.set("format", "json");
    url.searchParams.set("limit", "1");
    url.searchParams.set("countrycodes", "my");
    const res = await fetch(url, {
      headers: { "user-agent": "stay-personal-rent-map/0.1" },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error("area geocoding failed");
    const data = (await res.json()) as { lat: string; lon: string }[];
    const hit = data[0] ? { lat: Number(data[0].lat), lng: Number(data[0].lon) } : null;
    geoCache.set(query, hit);
    return hit;
  } catch {
    geoCache.set(query, null);
    return null;
  }
}

/** Deterministic per-listing offset so stacked centroid pins spread out. */
function jitter(sourceId: string): { dLat: number; dLng: number } {
  let h = 2166136261;
  for (const c of sourceId) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const a = ((h >>> 0) % 1000) / 1000;
  const b = (((h >>> 10) >>> 0) % 1000) / 1000;
  return { dLat: (a - 0.5) * 2 * JITTER_DEG, dLng: (b - 0.5) * 2 * JITTER_DEG };
}

/* ------------------------- detail-page phone --------------------------- */

/** Bounds extra requests per run; the rest catch up on later runs. */
const MAX_DETAIL_FETCHES = 25;
let detailFetches = 0;

/**
 * Detail pages embed the ad's phone at
 * __NEXT_DATA__ → props.initialState.adDetails.byID[<id>].attributes.phone
 * (verified against list-page phones). Returns null past the cap or on miss.
 */
async function phoneFromDetailPage(url: string): Promise<string | null> {
  if (detailFetches >= MAX_DETAIL_FETCHES) return null;
  detailFetches++;
  const p = await getPage();
  await politePause();
  try {
    const resp = await p.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
    if (!resp || resp.status() !== 200) return null;
    await p.waitForTimeout(1200);
    const attrs = await p.evaluate(() => {
      const raw = document.getElementById("__NEXT_DATA__")?.textContent;
      if (!raw) return null;
      const byID = JSON.parse(raw)?.props?.initialState?.adDetails?.byID ?? {};
      const first = Object.values(byID)[0] as { attributes?: Record<string, unknown> } | undefined;
      return first?.attributes ?? null;
    });
    if (!attrs) return null;
    return normalizePhoneMY(attrs.phone as string) ?? phoneFromText(attrs.body as string);
  } catch {
    return null;
  }
}

/* ------------------------------ adapter ------------------------------- */

const adCache = new Map<string, MudahAd>();
// Gender comes from re-querying the list with mudah's own Tenant Preference
// filter (roommate_gender_id=1|2) — ads on those pages are known restricted.
const genderById = new Map<string, Gender>();

export function parseMudahAds(raw: string | null, area: string): (MudahAd | null)[] {
  type Entry = { attributes?: MudahAd; links?: { imageBaseurl?: string } };
  const data = parseNextData(raw) as {
    props?: {
      pageProps?: { initialStore?: { ads?: unknown } };
      initialState?: { adListing?: { byID?: Record<string, Entry> } };
    };
  } | null;
  // The two verticals have different schemas, including when they return zero ads.
  const rooms = data?.props?.pageProps?.initialStore?.ads;
  const byId = data?.props?.initialState?.adListing?.byID;
  const isRooms = area.split("?")[0].endsWith("/rooms-for-rent");
  const list: (Entry | null)[] | null = isRooms
    ? Array.isArray(rooms) ? rooms : null
    : byId && typeof byId === "object" && !Array.isArray(byId) ? Object.values(byId) : null;
  if (!list) throw new SourceError("unrecognized Mudah listing payload");
  return list.map((ad) =>
    ad?.attributes ? { ...ad.attributes, imageBase: ad.links?.imageBaseurl } : null
  );
}

export const mudah: SourceAdapter = {
  name: "mudah",
  alwaysRefreshDetails: true,

  async listPage(area, page) {
    const p = await getPage();
    await politePause();
    const sep = area.includes("?") ? "&" : "?";
    const url = `${BASE}/${area}${page > 1 ? `${sep}o=${page}` : ""}`;
    const resp = await p.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
    if (!resp || resp.status() !== 200) throw new SourceError(`HTTP ${resp?.status() ?? "no response"}`);
    await p.waitForTimeout(1200);
    const raw = await p.evaluate(() => document.getElementById("__NEXT_DATA__")?.textContent ?? null);
    const ads = parseMudahAds(raw, area);
    const areaGender: Gender | null = area.includes("roommate_gender_id=2")
      ? "female"
      : area.includes("roommate_gender_id=1")
        ? "male"
        : null;
    const links: ListingLink[] = [];
    let malformedCount = 0;
    for (const ad of ads) {
      if (!ad?.listId || typeof ad.adviewUrl !== "string" || !ad.adviewUrl.trim()) {
        malformedCount++;
        continue;
      }
      const sourceId = String(ad.listId);
      if (!adCache.has(sourceId)) adCache.set(sourceId, ad);
      if (areaGender) genderById.set(sourceId, areaGender);
      links.push({ url: ad.adviewUrl, sourceId });
    }
    return { links, itemCount: ads.length, malformedCount };
  },

  // Parses the ad captured from the list page; only phone-less ads cost a request.
  async fetchDetail(url, sourceId, prev) {
    const ad = adCache.get(sourceId);
    if (!ad) return null;

    const priceRm = Number(ad.monthlyRent ?? String(ad.priceLabel ?? "").replace(/[^0-9.]/g, ""));
    if (!Number.isFinite(priceRm) || priceRm <= 0) return null;

    const areaName = ad.subareaName || ad.locationLabel || ad.regionName;
    if (!areaName) return null;
    const centroid = await geocodeArea(`${areaName}, ${ad.regionName ?? "Kuala Lumpur"}, Malaysia`);
    if (!centroid) return null;
    if (haversineMeters(centroid.lat, centroid.lng, GEO_CENTER.lat, GEO_CENTER.lng) > MUDAH_MAX_KM_FROM_CENTER * 1000) {
      return "excluded"; // outside the commutable conurbation
    }
    const { dLat, dLng } = jitter(sourceId);

    const photos: string[] = [];
    const base = ad.imageBase ?? "https://img.rnudah.com/images";
    for (const img of [ad.image, ...(ad.extraImages ?? [])]) {
      if (typeof img === "string" && img) photos.push(img.startsWith("http") ? img : `${base}${img}`);
      if (photos.length >= 6) break;
    }

    // list JSON → body text → previously stored → one detail-page fetch
    const phone =
      (ad.phoneHidden ? null : normalizePhoneMY(ad.phone)) ??
      phoneFromText(ad.body) ??
      prev?.phone ??
      (await phoneFromDetailPage(url));

    const now = new Date().toISOString();
    return {
      id: `mudah_${sourceId}`,
      source: "mudah",
      sourceId,
      url,
      title: ad.subject,
      priceRm,
      roomType: guessRoomType(ad.subject, ad.propertyTypeName),
      propertyName: null,
      area: areaName,
      address: ad.locationLabel ?? null,
      lat: centroid.lat + dLat,
      lng: centroid.lng + dLng,
      photos,
      furnished: null,
      availableFrom: null,
      gender: genderById.get(sourceId) ?? extractGender(ad.subject) ?? prev?.gender ?? null,
      minTermMonths: extractMinTerm(ad.subject),
      phone,
      contactName: ad.name?.trim() || prev?.contactName || null,
      notes: `Pin is approximate (${areaName} area — mudah publishes no exact coordinates).`,
      firstSeen: now,
      lastSeen: now,
      isActive: true,
    };
  },

  async close() {
    const close = closeBrowser;
    pagePromise = null;
    closeBrowser = null;
    adCache.clear();
    genderById.clear();
    geoCache.clear();
    detailFetches = 0;
    await close?.();
  },
};

function guessRoomType(title: string, propertyType?: string): RoomType {
  const t = title.toLowerCase();
  if (/\bmaster\b/.test(t)) return "master";
  if (/\b(middle|medium|tengah)\b/.test(t)) return "medium";
  if (/\b(small|kecil)\b/.test(t) || /\bsingle\s*(bed)?room\b/.test(t)) return "small";
  if (/\bstudio\b/.test(t)) return "studio";
  if (/\b(whole|entire)\s*(unit|house|apartment|condo)\b/.test(t)) return "unit";
  if (propertyType && propertyType !== "Room") return "unit";
  return "unknown";
}
