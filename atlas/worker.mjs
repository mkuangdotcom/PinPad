const shortHost = (url) =>
  url.hostname === "maps.app.goo.gl" ||
  (url.hostname === "goo.gl" && url.pathname.startsWith("/maps/"));
const mapsHost = (url) =>
  /^(?:(?:www|maps)\.)?google\.(?:com(?:\.my|\.sg|\.au)?|co\.uk|co\.in|de|fr|ca)$/.test(
    url.hostname,
  ) &&
  (url.pathname.startsWith("/maps") || url.hostname.startsWith("maps."));
const reply = (body, status) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function resolvePin(request) {
  if (request.method !== "GET") return reply({ error: "GET required" }, 405);
  if (request.headers.get("sec-fetch-site") === "cross-site")
    return reply({ error: "Same-origin requests only" }, 403);
  try {
    let url = new URL(new URL(request.url).searchParams.get("url"));
    if (!shortHost(url))
      return reply({ error: "Use a Google Maps short link" }, 400);
    const deadline = AbortSignal.timeout(8000);
    for (let hop = 0; hop < 5; hop++) {
      if (url.protocol !== "https:" || url.username || url.password || url.port)
        break;
      if (mapsHost(url)) return reply({ url: url.href }, 200);
      if (!shortHost(url)) break;
      const response = await fetch(url, {
        redirect: "manual",
        signal: deadline,
        headers: { "User-Agent": "Mozilla/5.0 (compatible; StayKL/1.0)" },
      });
      await response.body?.cancel();
      const next = response.headers.get("location");
      if (!next || response.status < 300 || response.status >= 400) break;
      url = new URL(next, url);
    }
  } catch {
    /* Invalid URL, unavailable redirect or deadline exceeded. */
  }
  return reply({ error: "Could not expand this Google Maps link" }, 422);
}

const worker = {
  fetch(request, env) {
    return new URL(request.url).pathname === "/resolve"
      ? resolvePin(request)
      : env.ASSETS.fetch(request);
  },
};

export default worker;
