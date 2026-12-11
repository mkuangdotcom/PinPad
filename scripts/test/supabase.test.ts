import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";

const old = "2026-01-01T00:00:00.000Z";
function storedRental(id: string) {
  return {
    id,
    source: "ibilik",
    source_id: id,
    title: "Fictional room",
    price_rm: 800,
    room_type: "small",
    photos: [],
    lat: 3.15,
    lng: 101.71,
    first_seen: old,
    last_seen: old,
    is_active: true,
    is_fav: false,
    contact_name: null,
    phone: null,
  };
}

test("the Supabase client reads every capped page and sends a batch in one database call", async () => {
  const rows = [storedRental("first"), storedRental("second")];
  const offsets: number[] = [];
  const orderBy: (string | null)[] = [];
  const batches: unknown[] = [];
  let rejectWrite = false;
  const server = createServer(async (req, res) => {
    const url = new URL(req.url!, "http://localhost");
    res.setHeader("Content-Type", "application/json");
    if (req.method === "GET" && url.pathname === "/rest/v1/listings") {
      // The test server returns at most one row regardless of the requested limit.
      const start = Number(url.searchParams.get("offset") ?? 0);
      offsets.push(start);
      orderBy.push(url.searchParams.get("order"));
      const matching = rows;
      const page = matching.slice(start, start + 1);
      const total = req.headers.prefer?.includes("count=exact") ? matching.length : "*";
      res.setHeader("Content-Range", (page.length ? start + "-" + start : "*") + "/" + total);
      res.end(JSON.stringify(page));
      return;
    }
    if (req.method === "POST" && url.pathname === "/rest/v1/rpc/save_scraped_listings") {
      let body = "";
      for await (const chunk of req) body += chunk;
      batches.push(JSON.parse(body).batch);
      if (rejectWrite) res.writeHead(400).end('{"code":"23514","message":"fixture rejected price"}');
      else res.end('{"created":1,"updated":2}');
      return;
    }
    res.writeHead(400).end('{"message":"unexpected test request"}');
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  // Node's test runner isolates each test file in a separate process.
  process.env.SUPABASE_URL = "http://127.0.0.1:" + address.port;
  process.env.SUPABASE_SERVICE_KEY = "sb_secret_fictional_fixture";
  try {
    const { db } = await import("../../lib/db");
    const existing = await db.listListings();
    assert.deepEqual(existing.map(row => row.sourceId), ["first", "second"]);
    assert.deepEqual(offsets, [0, 1]);
    const refreshed = {
      ...existing[1], id: "adapter-id", priceRm: 900, firstSeen: "2026-02-01T00:00:00.000Z",
      isActive: true, isFav: false,
    };
    const input = [existing[0], refreshed, { ...refreshed, id: "new", sourceId: "new" }];
    assert.deepEqual(await db.upsertListings(input), { created: 1, updated: 2 });
    assert.deepEqual(offsets, [0, 1]);
    assert.ok(orderBy.every(order => order === "id.asc"));
    assert.equal(batches.length, 1);
    assert.deepEqual((batches[0] as { source_id: string }[]).map(row => row.source_id),
      ["first", "second", "new"]);
    rejectWrite = true;
    await assert.rejects(db.upsertListings(input), { code: "23514" });
    assert.deepEqual(await db.upsertListings([]), { created: 0, updated: 0 });
    assert.equal(batches.length, 2);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
