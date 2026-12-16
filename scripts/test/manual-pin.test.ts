import assert from "node:assert/strict";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { Listing } from "../../lib/types";

function scraped(patch: Partial<Listing> = {}): Listing {
  return {
    id: "ibilik_fictional",
    source: "ibilik",
    sourceId: "fictional",
    url: "https://example.test/fictional-room",
    title: "Fictional room in TTDI",
    priceRm: 600,
    roomType: "small",
    propertyName: null,
    area: "TTDI",
    address: null,
    lat: 3.1504,
    lng: 101.625,
    pinPrecision: "area",
    photos: [],
    furnished: null,
    availableFrom: null,
    gender: null,
    minTermMonths: null,
    phone: null,
    contactName: null,
    notes: "Pin is approximate (TTDI area — the ad gives no address).",
    firstSeen: "2026-12-01T00:00:00.000Z",
    lastSeen: "2026-12-01T00:00:00.000Z",
    isActive: true,
    ...patch,
  };
}

test("a scrape keeps a pin placed by hand and still updates the rest of the listing", async () => {
  const cwd = process.cwd();
  const scratch = fs.mkdtempSync(join(tmpdir(), "staykl-manual-pin-"));
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  try {
    process.chdir(scratch);
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_KEY;
    const { db, dbBackend } = await import("../../lib/db");
    assert.equal(dbBackend, "file");
    await db.upsertListings([scraped()]);
    await db.upsertListings([scraped({ id: "ibilik_other", sourceId: "other", lat: 3.1, lng: 101.6 })]);

    const { NextRequest } = await import("next/server");
    const { PATCH } = await import("../../app/api/listings/[id]/route");
    const edit = (body: object) => PATCH(
      new NextRequest("http://localhost/api/listings/ibilik_fictional", { method: "PATCH", body: JSON.stringify(body) }),
      { params: Promise.resolve({ id: "ibilik_fictional" }) },
    );
    await edit({ notes: "Fictional note", lat: 3.1504, lng: 101.625 });
    const unchanged = (await db.listListings()).find((row) => row.id === "ibilik_fictional");
    assert.deepEqual([unchanged?.pinPrecision, unchanged?.notes], ["area", "Fictional note"]);
    await edit({ lat: "3.1462", lng: 101.6283 });
    const missing = await PATCH(
      new NextRequest("http://localhost/api/listings/none", { method: "PATCH", body: JSON.stringify({ lat: 3.1, lng: 101.6 }) }),
      { params: Promise.resolve({ id: "none" }) },
    );
    assert.equal(missing.status, 404);
    await db.upsertListings([scraped({ priceRm: 650, lastSeen: "2026-12-02T00:00:00.000Z" })]);
    await db.upsertListings([scraped({ id: "ibilik_other", sourceId: "other", lat: 3.2, lng: 101.7, lastSeen: "2026-12-02T00:00:00.000Z" })]);

    const rows = new Map((await db.listListings()).map((row) => [row.id, row]));
    const moved = rows.get("ibilik_fictional");
    assert.deepEqual([moved?.lat, moved?.lng, moved?.pinPrecision, moved?.priceRm], [3.1462, 101.6283, "manual", 650]);
    const walk = [{ stationId: "fictional-station", walkMin: 5, meters: 400, routed: true }];
    await db.setWalkEntries("ibilik_fictional", walk);
    await db.setWalkEntries("ibilik_other", walk);
    await db.setWalkEntries("kept", walk);
    await db.clearWalkEntries(["ibilik_fictional", "ibilik_other"]);
    assert.deepEqual(Object.keys(await db.getWalkCache()), ["kept"]);
    const other = rows.get("ibilik_other");
    assert.deepEqual([other?.lat, other?.lng, other?.pinPrecision], [3.2, 101.7, "area"]);
  } finally {
    process.chdir(cwd);
    if (url === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = url;
    if (key === undefined) delete process.env.SUPABASE_SERVICE_KEY;
    else process.env.SUPABASE_SERVICE_KEY = key;
    fs.rmSync(scratch, { recursive: true, force: true });
  }
});
