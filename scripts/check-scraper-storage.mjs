// A HEAD request exercises the listings table without downloading any listing.
async function checkStorage() {
  const { SUPABASE_URL: url, SUPABASE_SERVICE_KEY: key } = process.env;
  if (!url || !key) throw new Error("Set both SUPABASE_URL and SUPABASE_SERVICE_KEY in the repository's Actions secrets.");

  const headers = { apikey: key };
  if (!key.startsWith("sb_secret_")) {
    let role;
    try {
      role = JSON.parse(Buffer.from(key.split(".")[1], "base64url").toString()).role;
    } catch {
      // Supabase will authenticate the credential. Catch a public or mistyped key here.
    }
    if (role !== "service_role")
      throw new Error("SUPABASE_SERVICE_KEY must contain a Supabase secret key or a legacy service_role key.");
    headers.Authorization = `Bearer ${key}`;
  }

  if (!URL.canParse(url)) throw new Error("Check the project URL in SUPABASE_URL.");
  const endpoint = new URL(url);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname);
  if (endpoint.protocol !== "https:" && !(local && endpoint.protocol === "http:"))
    throw new Error("Use an HTTPS Supabase project URL, or HTTP for a local test.");
  endpoint.pathname = endpoint.pathname.replace(/\/$/, "") + "/rest/v1/listings";
  endpoint.search = "select=id&limit=0";
  let response;
  try {
    response = await fetch(endpoint, {
      method: "HEAD",
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    if (["ENOTFOUND", "EAI_AGAIN"].includes(error.cause?.code))
      throw new Error("Supabase DNS lookup failed. Check the project URL and project status.");
    throw new Error("Could not reach the Supabase listings API. Check the project URL and connectivity.");
  }
  if (!response.ok)
    throw new Error(`Supabase listings check returned HTTP ${response.status}. Check the project, API key and listings table.`);
  if (!response.headers.has("content-range"))
    throw new Error("The endpoint did not return a listings table response. Check the Supabase project URL.");
  console.log("Supabase listings table responded to the read-only check.");
}

checkStorage().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
