import { NextResponse } from "next/server";
import { googleMapsCoordinates, parseGoogleMapsLink } from "@/lib/googleMaps";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { link?: unknown } | null;
  let link = typeof body?.link === "string" ? parseGoogleMapsLink(body.link) : null;
  if (!link?.short) {
    return NextResponse.json({ error: "Paste a Google Maps share link." }, { status: 400 });
  }

  try {
    const signal = AbortSignal.timeout(5000);
    for (let redirects = 0; redirects < 3 && link.short; redirects++) {
      const response = await fetch(link.url, { redirect: "manual", cache: "no-store", signal });
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (response.status < 300 || response.status >= 400 || !location) break;
      const target = parseGoogleMapsLink(new URL(location, link.url).href);
      if (!target) break;
      link = target;
    }
  } catch {
    return NextResponse.json({ error: "Couldn’t open that share link. Try again or paste the full link." }, { status: 502 });
  }

  const position = link.short ? null : googleMapsCoordinates(link.url);
  if (position) return NextResponse.json(position);
  return NextResponse.json({ error: "The link needs a pin. Try sharing a pinned spot or search by address." }, { status: 422 });
}
