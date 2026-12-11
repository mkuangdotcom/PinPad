import { destinations, tidy } from "./places.js";
import { isBus, modeName } from "./map-style.js";
import { inArea } from "./bounds.mjs";
const normal = (value) =>
  String(value || "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\bjln\b/g, "jalan")
    .replace(/\bbkt\b/g, "bukit")
    .replace(/\bkg\b/g, "kampung")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
export const coordText = (p) =>
  p.lat.toFixed(5) + "° N, " + p.lng.toFixed(5) + "° E";
const decimalPair =
  /^\s*([+-]?\d+(?:\.\d+)?)\s*°?\s*([NS]?)\s*(?:[,;]\s*|\s+)([+-]?\d+(?:\.\d+)?)\s*°?\s*([EW]?)\s*$/i;

function pin(lat, lng, name) {
  const p = { lat: Number(lat), lng: Number(lng) };
  if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng) || !inArea(p))
    throw Error(
      "This pin is outside the Klang Valley. Check the latitude and longitude.",
    );
  return { ...p, name: name || "Pinned location" };
}
function coordinates(text) {
  const m = text.match(decimalPair);
  if (m) {
    const signed = (value, dir) =>
      dir
        ? (dir === "S" || dir === "W" ? -1 : 1) * Math.abs(Number(value))
        : Number(value);
    return pin(
      signed(m[1], m[2].toUpperCase()),
      signed(m[3], m[4].toUpperCase()),
    );
  }
  const dms = text.match(
    /^(\d+)°\s*(\d+)['′]\s*(\d+(?:\.\d+)?)["″]?\s*([NS])\s*[,;\s]+(\d+)°\s*(\d+)['′]\s*(\d+(?:\.\d+)?)["″]?\s*([EW])$/i,
  );
  if (dms) {
    if ([2, 3, 6, 7].some((i) => Number(dms[i]) >= 60))
      throw Error("Minutes and seconds must be less than 60.");
    const number = (i) =>
      (+dms[i] + dms[i + 1] / 60 + dms[i + 2] / 3600) *
      (/[SW]/i.test(dms[i + 3]) ? -1 : 1);
    return pin(number(1), number(5));
  }
  return null;
}
export function parseDestination(raw) {
  const text = raw.trim();
  if (!text) return { query: "" };
  const direct = coordinates(text);
  if (direct) return { pin: direct };
  if (
    !/^(?:https?:\/\/|(?:maps\.|www\.|goo\.gl\/|google\.[a-z.]+\/maps))/i.test(
      text,
    )
  ) {
    if (/^[+-]?[\d.]+\s*[,;]\s*[-+.\d\s]*$/.test(text))
      throw Error(
        "Enter latitude, then longitude. For example 3.15786, 101.71173.",
      );
    return { query: text };
  }
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : "https://" + text);
  } catch {
    throw Error("Paste the full Google Maps link, including the pin.");
  }
  if (url.username || url.password || url.port)
    throw Error("Use a Google Maps pin link.");
  const host = url.hostname.toLowerCase();
  if (
    host === "maps.app.goo.gl" ||
    (host === "goo.gl" && url.pathname.startsWith("/maps/"))
  )
    return { short: url.href.replace(/^http:/, "https:") };
  if (
    !/^(?:(?:www|maps)\.)?google\.(?:com(?:\.my|\.sg|\.au)?|co\.uk|co\.in|de|fr|ca)$/.test(
      host,
    ) ||
    (!url.pathname.startsWith("/maps") && !host.startsWith("maps."))
  )
    throw Error(
      "Paste a Google Maps pin link or search for the place by name.",
    );
  let path;
  try {
    path = decodeURIComponent(url.pathname).replaceAll("+", " ");
  } catch {
    throw Error("This Maps link contains invalid characters. Copy it again.");
  }
  const place = path.match(/\/place\/([^/]+)/)?.[1]?.trim();
  const explicit = path.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  if (explicit)
    return {
      pin: pin(
        explicit[1],
        explicit[2],
        place && !coordinatesName(place) ? place : undefined,
      ),
    };
  const where =
    url.searchParams.get("destination") ||
    url.searchParams.get("query") ||
    url.searchParams.get("q") ||
    place;
  if (where) {
    const c = coordinates(where.replace(/^loc:/, ""));
    return c ? { pin: c } : { query: where };
  }
  const center = url.searchParams.get("ll");
  if (center) {
    const c = coordinates(center);
    if (c) return { pin: c };
  }
  const m = path.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  if (m) return { pin: pin(m[1], m[2]) };
  throw Error(
    "This link has no readable pin. Paste the coordinates or search for the place by name.",
  );
}
function coordinatesName(value) {
  return decimalPair.test(value) || /^\d+°/.test(value);
}
export function entry(name, detail, lng, lat, kind, aliases = "") {
  return {
    name,
    detail,
    lng,
    lat,
    kind,
    key: normal(name),
    terms: normal(name + " " + aliases + " " + detail),
  };
}
export function stationIndex(network) {
  const services = new Map(network.lines.map((l) => [l.id, l])),
    entries = [],
    seen = new Set();
  for (const [id, node] of Object.entries(network.graph.nodes)) {
    const route = services.get(node.route);
    if (!route) continue;
    const name = tidy(node.name),
      bus = isBus(route.category);
    const k = [
      name,
      node.lng.toFixed(4),
      node.lat.toFixed(4),
      bus ? "bus" : node.route,
    ].join("|");
    if (seen.has(k)) continue;
    seen.add(k);
    const detail = bus
      ? "Bus stop · " + route.shortName
      : route.name + " · " + id;
    entries.push(
      entry(
        name,
        detail,
        node.lng,
        node.lat,
        bus ? "bus" : "train",
        bus ? "" : id + " station " + modeName(route.category),
      ),
    );
  }
  for (const p of destinations)
    entries.push(entry(p.name, "Kuala Lumpur", p.lng, p.lat, "pin"));
  return entries;
}
export function search(index, text, centre) {
  const term = normal(text),
    words = term.split(" ").filter(Boolean);
  if (!words.length) return [];
  const candidates = [];
  for (const p of index) {
    if (!words.every((w) => p.terms.includes(w))) continue;
    const contiguous = p.key.includes(term);
    let rank =
      p.key === term ? 0 : p.key.startsWith(term) ? 3 : contiguous ? 9 : 13;
    if (!contiguous && words.every((w) => p.key.includes(w))) rank -= 2;
    if (p.kind === "train") rank -= 1.4;
    rank += Math.min(
      2.3,
      Math.hypot((p.lng - centre[0]) * 111, (p.lat - centre[1]) * 111) * 0.035,
    );
    candidates.push({ p, rank });
  }
  candidates.sort(
    (a, b) =>
      a.rank - b.rank ||
      a.p.name.length - b.p.name.length ||
      a.p.name.localeCompare(b.p.name),
  );
  const results = [];
  for (const { p } of candidates) {
    if (
      /^(Station|Subway|Train station|Railway station) ·/.test(p.detail) &&
      results.some(
        (q) =>
          q.kind === "train" &&
          q.key === p.key &&
          Math.hypot(p.lng - q.lng, p.lat - q.lat) < 0.004,
      )
    )
      continue;
    if (
      results.some(
        (q) =>
          q.key === p.key &&
          q.detail === p.detail &&
          Math.hypot(p.lng - q.lng, p.lat - q.lat) < 0.001,
      )
    )
      continue;
    results.push(p);
    if (results.length === 7) break;
  }
  return results;
}
