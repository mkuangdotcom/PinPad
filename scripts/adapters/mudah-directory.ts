import { load } from "cheerio";
import { parseNextData, SourceError } from "../lib/source";

export interface MudahAd {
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
  fromDirectoryCard?: true;
  name?: string;
  /** description text — present on apartments-condos ads, which lack `phone` */
  body?: string;
}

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

const publisher = "https://www.mudah.my";

export function mudahDirectoryUrl(area: string, page: number) {
  const url = new URL(publisher + "/" + area);
  // Older saved commands use a category that now redirects to the general classifieds.
  url.pathname = url.pathname.replace(/\/apartments-condos-for-rent$/, "/apartment-condominium-for-rent");
  if (page > 1) url.searchParams.set("o", String(page));
  return url;
}

export function matchesMudahDirectory(requested: URL, actual: URL) {
  return requested.origin === actual.origin && requested.pathname === actual.pathname
    && [...requested.searchParams].every(([key, value]) => actual.searchParams.get(key) === value);
}

function originalAd(href: string, id: string) {
  try {
    const url = new URL(href, publisher);
    if (url.origin === publisher && !url.username && !url.password
      && /^\d+$/.test(id) && url.pathname.match(/-(\d+)\.htm$/i)?.[1] === id) {
      return url.origin + url.pathname;
    }
  } catch { /* Ignore links that cannot identify an ad. */ }
  return null;
}

export function parseMudahDirectory(html: string, area: string): (MudahAd | null)[] {
  const $ = load(html);
  const legacy = $("#__NEXT_DATA__").text();
  const anchors = $('a[data-type="adlist_ad"][data-listid][href]').toArray();

  // The ItemList counts regular results on this page. Featured and related ads
  // have separate cards. Titles can repeat, so join photo and price by ad ID.
  const directory = mudahDirectoryUrl(area.split("?")[0], 1).href;
  let expected: number | undefined;
  for (const block of $('script[type="application/ld+json"]').toArray()) {
    let schemas;
    try { schemas = JSON.parse($(block).text()); } catch { continue; }
    const list = [schemas].flat().find((entry) => entry?.["@type"] === "ItemList"
      && typeof entry.url === "string"
      // Both live categories currently repeat their origin in the structured URL.
      && [directory, publisher + directory].includes(entry.url.split("?")[0])
      && Array.isArray(entry.itemListElement) && entry.numberOfItems === entry.itemListElement.length);
    if (list) { expected = list.numberOfItems; break; }
  }
  if (legacy && (expected === undefined || (!anchors.length && expected !== 0))) return parseMudahAds(legacy, area);
  if (expected === undefined) throw new SourceError("unrecognized Mudah rental directory");

  const seen = new Set<string>();
  const cards = new Map<string, MudahAd | null>();
  const photos = new Map<string, string>();
  for (const anchor of anchors) {
    const card = $(anchor);
    const id = card.attr("data-listid")!;
    const url = originalAd(card.attr("href")!, id);
    if (!url) continue;
    seen.add(id);
    const photo = card.find('img[src^="https://img.rnudah.com/"]').first().attr("src");
    if (photo) photos.set(id, photo);

    const location = card.find('img[src$="/location.svg"]').first().parent();
    if (!location.length) continue;
    const title = location.prev("p").text().trim();
    const address = location.find("p").text().trim();
    const parts = address.split(",").map((part) => part.trim());
    const region = parts.at(-1);
    const neighbourhood = parts.at(-2);
    const period = card.find("span").filter((_, span) => !$(span).children().length
      && $(span).text().trim().toLowerCase() === "per month");
    const amount = /^RM\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)$/i.exec(period.prev().text().trim());
    const monthlyRent = amount ? Number(amount[1].replaceAll(",", "")) : 0;
    if (!title || !neighbourhood || !region || period.length !== 1 || !monthlyRent || cards.has(id)) {
      cards.set(id, null);
      continue;
    }
    cards.set(id, {
      listId: Number(id), subject: title, adviewUrl: url, monthlyRent,
      subareaName: neighbourhood, regionName: region, locationLabel: address,
      propertyTypeName: area.split("?")[0].endsWith("/rooms-for-rent") ? "Room" : "Apartment / Condominium",
      fromDirectoryCard: true,
    });
  }
  if (seen.size > expected) throw new SourceError("Mudah rental cards disagree with the results count");
  const results = [...cards.entries()].map(([id, ad]) => ad && { ...ad, image: photos.get(id) });
  return results.concat(Array(expected - results.length).fill(null));
}
