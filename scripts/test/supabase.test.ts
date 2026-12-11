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

test("a capped Supabase response preserves stored identity and admin changes during a refresh", async () => {
  const rows = [storedRental("first"), storedRental("second")];
  const offsets: number[] = [];
  const orderBy: (string | null)[] = [];
  const writes: Record<string, unknown>[] = [];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url!, "http://localhost");
    res.setHeader("Content-Type", "application/json");
    if (req.method === "GET" && url.pathname === "/rest/v1/listings") {
      // The test server returns at most one row regardless of the requested limit.
      const start = Number(url.searchParams.get("offset") ?? 0);
      offsets.push(start);
      orderBy.push(url.searchParams.get("order"));
      const ids = url.searchParams.get("source_id");
      const matching = rows.filter(row => !ids || ids.includes(row.source_id));
      const page = matching.slice(start, start + 1);
      const total = req.headers.prefer?.includes("count=exact") ? matching.length : "*";
      res.setHeader("Content-Range", (page.length ? start + "-" + start : "*") + "/" + total);
      res.end(JSON.stringify(page));
      return;
    }
    if (req.method === "POST") {
      if (url.pathname === "/rest/v1/listings") {
        let body = "";
        for await (const chunk of req) body += chunk;
        // The admin hides and stars the home after the lookup and before the upsert.
        rows[1].is_active = false;
        rows[1].is_fav = true;
        const updates = JSON.parse(body);
        for (const update of updates) {
          writes.push(update);
          const previous = rows.find(row => row.source_id === update.source_id);
          if (previous) Object.assign(previous, update);
          else rows.push({ ...storedRental(update.id), ...update });
        }
      }
      res.writeHead(201).end();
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
    await db.upsertListings([existing[0], refreshed, { ...refreshed, id: "new", sourceId: "new" }]);
    assert.deepEqual(offsets, [0, 1, 0, 1]);
    assert.ok(orderBy.every(order => order === "id.asc"));
    assert.equal(rows[1].id, "second");
    assert.equal(rows[1].first_seen, old);
    assert.equal(rows[1].price_rm, 900);
    assert.equal(rows[1].is_active, false);
    assert.equal(rows[1].is_fav, true);
    assert.equal(rows[2].is_active, true);
    assert.equal(rows[2].is_fav, false);
    assert.equal(writes.length, 3);
    assert.ok(writes.every(row => !("is_active" in row || "is_fav" in row)));
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
