import { inArea } from "./bounds.mjs";

// The static export accepts only the credited project catalogue. Current vacancy
// notices have their own local preview path and are never imported by the build.
const commonFields = [
  "id", "name", "area", "type", "price", "lng", "lat",
  "source", "kind", "priceBasis", "locationPrecision",
];

function fieldsMatch(value, names) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === names.length && names.every((name) => Object.hasOwn(value, name));
}

function plainLabel(value) {
  return typeof value === "string" && value.length <= 180 && value.trim().length > 0
    && !/[<>\u0000-\u001f]/u.test(value);
}

function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function originalUrl(source, programme) {
  if (!fieldsMatch(source, ["name", "url"]) || typeof source.url !== "string") return false;
  let url;
  try { url = new URL(source.url); } catch { return false; }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
  if (programme) {
    return source.name === "DBKL" && [
      "archive.data.gov.my", "www.dbkl.gov.my", "ppkl.dbkl.gov.my", "eperumahan.dbkl.gov.my",
    ].includes(url.hostname) && url.pathname !== "/";
  }
  if (source.name === "BeLive") {
    return url.hostname === "www.belive.asia" && /^\/booking(?:-v2)?\/[a-zA-Z0-9_-]+\/?$/.test(url.pathname)
      && !url.hash && !url.search;
  }
  if (source.name === "SpeedHome") {
    return url.hostname === "speedhome.com" && /^\/details\/[a-z0-9_-]+-[a-z0-9]+\/?$/i.test(url.pathname)
      && !url.hash && !url.search;
  }
  if (source.name === "Roomz") {
    return url.hostname === "roomz.asia" && /^\/my\/rent\/(?:room|property)\/[a-z]{6}\/[^/?#]+$/.test(url.pathname)
      && !url.hash && !url.search;
  }
  if (source.name === "Mudah") {
    return url.hostname === "www.mudah.my" && /^\/[^/?#]+-\d+\.htm$/i.test(url.pathname)
      && !url.hash && !url.search;
  }
  if (source.name === "iBilik") {
    return url.hostname === "www.ibilik.com"
      && /^\/room-rentals\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[^/?#]+$/i.test(url.pathname)
      && !url.hash && !url.search;
  }
  return source.name === "MPSepang" && url.hostname === "epharta.mpsepang.gov.my"
    && url.pathname === "/home/advertisement_premis" && !url.search;
}

// These are public images linked by the room card or council notice. Only the
// local listing format accepts them; programme exports keep their own schema.
export function isPublisherPhoto(publisher, value) {
  if (typeof value !== "string" || !value.startsWith("https://") || value.length > 500 || /\s/.test(value)) return false;
  if (publisher === "BeLive") {
    return /^https:\/\/d22mswjtbctm8c\.cloudfront\.net\/Malaysia\/production\/(?:property|general)\/[a-zA-Z0-9_-]+\.(?:jpg|jpeg|png|webp)$/i.test(value);
  }
  if (publisher === "SpeedHome") {
    return /^https:\/\/image\.speedhome\.com\/speedrent-backend\/images\/property\/[a-z0-9_-]+\/[a-z0-9_-]+-medium\.jpg$/i.test(value);
  }
  // Roomz serves gallery images only through signed links that expire.
  if (publisher === "Roomz") {
    return /^https:\/\/roomz-my-production\.oss-ap-southeast-3\.aliyuncs\.com\/(?:room|property)_photos\/\d+\/\d+\/[A-Za-z0-9_%=-]+-preview\.(?:jpe?g|png|webp)\?Expires=\d+&OSSAccessKeyId=[A-Za-z0-9]+&Signature=[A-Za-z0-9%]+$/.test(value);
  }
  if (publisher === "Mudah") {
    return /^https:\/\/img\.rnudah\.com\/[A-Za-z0-9/_.-]+\.(?:jpe?g|png|webp)$/i.test(value);
  }
  if (publisher === "iBilik") {
    return /^https:\/\/(?:assets-prod|legacy-assets)\.ibilik\.com\/[A-Za-z0-9/_.-]+\.(?:jpe?g|png|webp)$/i.test(value);
  }
  return publisher === "MPSepang" && /^https:\/\/epharta\.mpsepang\.gov\.my\/iklan\/[a-zA-Z0-9_-]+\.(?:png|jpe?g|webp)$/i.test(value);
}

export function hasAreaPin(home) {
  return home?.locationPrecision === "area";
}

function pinKind(home) {
  const name = home?.source?.name;
  if (name === "SpeedHome" || name === "Roomz") return "publisher";
  if (name === "Mudah") return "area";
  if (name === "iBilik") return home.locationPrecision === "publisher" ? "publisher" : "area";
  return "development";
}

function validTimestamp(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d\d:\d\d:\d\d(?:\.\d{1,6})?Z$/.test(value)
    && validDate(value.slice(0, 10)) && Number.isFinite(Date.parse(value));
}

export function validateRentalSources(snapshot, kind) {
  if (kind !== "programme" && kind !== "listing") throw Error("Unknown rental source");
  const programme = kind === "programme";
  if (!fieldsMatch(snapshot, ["schemaVersion", "checkedAt", "homes"])
    || snapshot.schemaVersion !== 1 || !Array.isArray(snapshot.homes)
    || (programme && !snapshot.homes.length)
    || !validTimestamp(snapshot.checkedAt)) {
    throw Error("Invalid rental source snapshot");
  }
  const ids = new Set();

  for (const home of snapshot.homes) {
    const council = !programme && home?.source?.name === "MPSepang";
    const speedHome = !programme && home?.source?.name === "SpeedHome";
    const roomz = !programme && home?.source?.name === "Roomz";
    const mudah = !programme && home?.source?.name === "Mudah";
    const ibilik = !programme && home?.source?.name === "iBilik";
    const listingPhoto = speedHome || roomz || mudah || ibilik;
    const expected = [...commonFields];
    if (council) expected.push("closesOn");
    if (speedHome && Object.hasOwn(home, "availableFrom")) {
      expected.push("availableFrom");
      if (!validDate(home.availableFrom)) throw Error("Invalid SpeedHome availability date");
    }
    if (!programme && home && Object.hasOwn(home, "photos")) {
      expected.push("photos", "photoScope");
      const validScope = council ? home.photoScope === "notice" : listingPhoto ? home.photoScope === "listing"
        : ["room-type", "building"].includes(home.photoScope);
      if (!validScope || !Array.isArray(home.photos) || !home.photos.length || home.photos.length > 8
        || new Set(home.photos).size !== home.photos.length || !home.photos.every((url) => isPublisherPhoto(home.source?.name, url))) {
        throw Error("Invalid rental source photos");
      }
    }
    const idPattern = programme ? /^dbkl-[a-z0-9-]+$/ : council ? /^sepang-[a-z0-9-]+$/
      : speedHome ? /^speedhome-\d+$/ : roomz ? /^roomz-(?:room|property)-[a-z]{6}$/
        : mudah ? /^mudah-\d+$/
          : ibilik ? /^ibilik-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
            : /^belive-[a-z0-9-]+$/;
    const ibilikId = ibilik ? home.id.slice("ibilik-".length) : "";
    const mudahId = mudah ? home.id.slice("mudah-".length) : "";
    if (!fieldsMatch(home, expected) || home.kind !== kind || typeof home.id !== "string"
      || !idPattern.test(home.id)
      || ids.has(home.id) || home.locationPrecision !== pinKind(home)
      || ![home.name, home.area, home.type, home.priceBasis].every(plainLabel)
      || ![home.price, home.lng, home.lat].every(Number.isFinite) || home.price <= 0
      || !inArea(home)
      || !originalUrl(home.source, programme) || (council && !validDate(home.closesOn))
      || (roomz && !home.source.url.includes(`/my/rent/${home.id.split("-")[1]}/${home.id.split("-")[2]}/`))
      || (mudah && !home.source.url.toLowerCase().endsWith(`-${mudahId}.htm`))
      || (ibilik && !home.source.url.includes(`/room-rentals/${ibilikId}/`))) {
      throw Error("Invalid rental source record");
    }
    ids.add(home.id);
  }
  return snapshot;
}

export const SNAPSHOT_PUBLISHERS = ["SpeedHome", "Roomz", "BeLive", "MPSepang", "Mudah", "iBilik"];
// Malaysian mobile and landline numbers, with or without the country code and separators.
export const PHONE_LIKE = /\+?6?0[\s-]?(?:1\d|[3-9])(?:[\s-]?\d){7,8}/;
const EMAIL_LIKE = /[\w.+-]+@[\w-]+\.[\w.-]+/;
const SNAPSHOT_TEXT = ["name", "area", "type", "priceBasis"];

// The committed listing snapshot keeps listing facts, original links and
// publisher photos. Contact details stay out.
export function validateListingSnapshot(snapshot) {
  if (!fieldsMatch(snapshot, ["schemaVersion", "scrapedAt", "sources", "homes"])
    || snapshot.schemaVersion !== 1 || !validTimestamp(snapshot.scrapedAt)
    || !Array.isArray(snapshot.sources) || !Array.isArray(snapshot.homes)) {
    throw Error("Invalid listing snapshot");
  }
  const names = new Set();
  for (const source of snapshot.sources) {
    if (!fieldsMatch(source, ["name", "checkedAt", "count"]) || !SNAPSHOT_PUBLISHERS.includes(source.name)
      || names.has(source.name) || !validTimestamp(source.checkedAt)
      || Date.parse(source.checkedAt) > Date.parse(snapshot.scrapedAt)
      || source.count !== snapshot.homes.filter((home) => home?.source?.name === source.name).length) {
      throw Error("Invalid listing snapshot source");
    }
    names.add(source.name);
  }
  validateRentalSources({ schemaVersion: 1, checkedAt: snapshot.scrapedAt, homes: snapshot.homes }, "listing");
  if (snapshot.homes.some((home) => !names.has(home.source.name)
    || SNAPSHOT_TEXT.some((field) => PHONE_LIKE.test(home[field]) || EMAIL_LIKE.test(home[field])))) {
    throw Error("Invalid listing snapshot record");
  }
  return snapshot;
}

export function malaysiaDay(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kuala_Lumpur", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(date);
}
