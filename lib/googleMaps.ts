const FULL_LINK_HOSTS = new Set([
  "google.com",
  "www.google.com",
  "maps.google.com",
  "google.com.my",
  "www.google.com.my",
  "maps.google.com.my",
]);

const COORDINATE_PAIR = /^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/;

export function parseGoogleMapsLink(value: string): { url: URL; short: boolean } | null {
  if (value.length > 2048) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.port || url.username || url.password) return null;

  if (
    (url.hostname === "maps.app.goo.gl" && /^\/[\w-]+\/?$/.test(url.pathname)) ||
    (url.hostname === "goo.gl" && /^\/maps\/[\w-]+\/?$/.test(url.pathname))
  ) {
    url.search = "";
    url.hash = "";
    return { url, short: true };
  }
  if (
    FULL_LINK_HOSTS.has(url.hostname) &&
    (/^\/maps(?:\/|$)/.test(url.pathname) ||
      (url.hostname.startsWith("maps.") && url.pathname === "/"))
  ) {
    return { url, short: false };
  }
  return null;
}

function coordinates(value: string | null): { lat: number; lng: number } | null {
  const match = value?.trim().match(COORDINATE_PAIR);
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

export function googleMapsCoordinates(url: URL): { lat: number; lng: number } | null {
  const destination = url.searchParams.get("destination");
  if (destination !== null) return coordinates(destination);

  const query =
    coordinates(url.searchParams.get("query")) ?? coordinates(url.searchParams.get("q"));
  if (query) return query;

  let path: string;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  if (/^\/maps\/dir(?:\/|$)/.test(path)) return null;
  const pin = path.match(/!3d(-?[\d.]+)!4d(-?[\d.]+)/);
  if (pin) return coordinates(`${pin[1]},${pin[2]}`);
  const centre = path.match(/@(-?[\d.]+),(-?[\d.]+)(?:,|\/|$)/);
  return coordinates(centre ? `${centre[1]},${centre[2]}` : url.searchParams.get("center"));
}
