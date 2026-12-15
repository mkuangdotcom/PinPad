import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import type { Listing } from "../../lib/types";
import { offsetAreaPin } from "../../lib/area-pin";
import { hasUnverifiedMudahPin, isCityOnlyMudahArea } from "../../lib/mudah-location";
import { parseIBilikListingPage } from "../adapters/ibilik";
import { matchesMudahDirectory, mudahDirectoryUrl, parseMudahAds, parseMudahDirectory } from "../adapters/mudah-directory";
import { parseSpeedHomeProperties } from "../adapters/speedhome";
import { DETAIL_REFRESH_HOURS, SCRAPE_WRITE_BATCH_SIZE, SCRAPE_WRITE_MAX_DELAY_MS } from "../config";
import { scrapeSource } from "../lib/scrape-source";
import { SourceError, type ListingPage, type SourceAdapter } from "../lib/source";

const old = "2026-01-01T00:00:00.000Z";

function listing(id: string, patch: Partial<Listing> = {}): Listing {
  return {
    id,
    source: "ibilik",
    sourceId: id,
    url: `https://example.test/${id}`,
    title: "Fictional room near KLCC",
    priceRm: 875,
    roomType: "small",
    propertyName: null,
    area: "KLCC",
    address: null,
    lat: 3.1579,
    lng: 101.7116,
    photos: [],
    furnished: null,
    availableFrom: null,
    gender: null,
    minTermMonths: null,
    phone: null,
    contactName: null,
    notes: null,
    firstSeen: old,
    lastSeen: old,
    isActive: true,
    ...patch,
  };
}

function page(...ids: string[]): ListingPage {
  return {
    links: ids.map((id) => ({ url: `https://example.test/${id}`, sourceId: id })),
    itemCount: ids.length,
  };
}

function fixture(
  previous: Listing[] = [],
  adapterOverrides: Partial<SourceAdapter> = {},
) {
  const existing = new Map(previous.map((row) => [row.sourceId, row]));
  const rows = new Map(existing);
  const messages: string[] = [];
  const adapter: SourceAdapter = {
    name: "ibilik",
    async listPage() { return page(); },
    async fetchDetail(_url, id) { return listing(id); },
    ...adapterOverrides,
  };
  const store = {
    async upsertListings(updates: Listing[]) {
      let created = 0;
      for (const row of updates) {
        created += Number(!rows.has(row.sourceId));
        rows.set(row.sourceId, row);
      }
      return { created, updated: updates.length - created };
    },
  };
  const logger = {
    log(message: string) { messages.push(message); },
    error(message: string) { messages.push(message); },
  };
  return {
    rows,
    messages,
    store,
    run(options: Partial<{ maxPages: number; dryRun: boolean; refresh: boolean }> = {}) {
      return scrapeSource(adapter, ["kuala-lumpur/kl-city-centre"], existing, store, {
        maxPages: 2,
        dryRun: false,
        refresh: false,
        ...options,
      }, logger);
    },
  };
}

test("a failed later page and failed details preserve existing listings while saving usable results", async () => {
  const missing = listing("absent");
  const known = listing("seen-but-detail-blocked", { isFav: true, notes: "Fictional notes" });
  const unavailable = listing("previously-inactive", { isActive: false });
  let closed = false;
  const run = fixture([missing, known, unavailable], {
    async listPage(_area, pageNumber) {
      if (pageNumber > 1) throw new SourceError("HTTP 503");
      return page(known.id, unavailable.id, "usable");
    },
    async fetchDetail(_url, id) {
      if (id === known.id) throw new SourceError("HTTP 403");
      return id === unavailable.id ? null : listing(id);
    },
    async close() { closed = true; },
  });

  assert.equal(await run.run(), "partial");
  assert.equal(closed, true);
  assert.deepEqual(run.rows.get(missing.id), missing);
  assert.deepEqual(run.rows.get(known.id), known);
  assert.deepEqual(run.rows.get(unavailable.id), unavailable);
  assert.ok(run.rows.get("usable")?.isActive);
  assert.match(run.messages.join("\n"), /2 failed \(2 stored listings retained\)/);
});

test("a successful targeted capped scan saves usable results and cannot deactivate older rows", async () => {
  const older = listing("older");
  const run = fixture([older], { async listPage() { return page("new"); } });

  assert.equal(await run.run({ maxPages: 1 }), "usable");
  assert.deepEqual(run.rows.get(older.id), older);
  assert.ok(run.rows.get("new")?.isActive);
  assert.match(run.messages.join("\n"), /1 capped areas/);
});

test("explicit empty pages and index failures get distinct outcomes without writes", async () => {
  const previous = listing("existing");
  const empty = fixture([previous]);
  const unknown = fixture([previous], {
    async listPage() { return parseIBilikListingPage("<html><h1>Unexpected page</h1></html>"); },
  });
  for (const run of [empty, unknown]) {
    run.store.upsertListings = async () => assert.fail("unexpected listing write");
  }

  assert.equal(await empty.run(), "empty");
  assert.equal(await unknown.run(), "failed");
  assert.deepEqual([...empty.rows.values()], [previous]);
  assert.deepEqual([...unknown.rows.values()], [previous]);
});

test("repeated source pages are partial and their listings are deduplicated", async () => {
  const run = fixture([], { async listPage() { return page("same"); } });
  assert.equal(await run.run(), "partial");
  assert.equal(run.rows.size, 1);
  assert.match(run.messages.join("\n"), /1 repeated pages/);
});

test("all unusable details fail, while records explicitly outside scope are counted separately", async () => {
  const invalid = fixture([], {
    async listPage() { return page("missing-coordinates"); },
    async fetchDetail(_url, id) { return listing(id, { lng: NaN }); },
  });
  const excluded = fixture([], {
    async listPage() { return page("outside-scope"); },
    async fetchDetail() { return "excluded"; },
  });
  assert.equal(await invalid.run({ maxPages: 1 }), "failed");
  assert.equal(await excluded.run({ maxPages: 1 }), "empty");
  assert.equal(invalid.rows.size + excluded.rows.size, 0);
  assert.match(excluded.messages.join("\n"), /1 excluded, 0 failed/);
});

test("fresh records remain unchanged regardless of admin availability", async () => {
  const date = new Date(Date.now() - 60000).toISOString();
  const active = listing("fresh-active", { lastSeen: date, isFav: true });
  const inactive = listing("fresh-inactive", { lastSeen: date, isActive: false });
  const requested: string[] = [];
  const run = fixture([active, inactive], {
    async listPage() { return page(active.id, inactive.id); },
    async fetchDetail(_url, id) {
      requested.push(id);
      return null;
    },
  });
  assert.equal(await run.run({ maxPages: 1 }), "usable");
  assert.deepEqual(requested, []);
  assert.deepEqual(run.rows.get(active.id), active);
  assert.deepEqual(run.rows.get(inactive.id), inactive);
});

test("a fresh index match never extends the detail refresh window", async (t) => {
  const checkedAt = Date.parse(old);
  const cutoff = checkedAt + DETAIL_REFRESH_HOURS * 3600 * 1000;
  let now = cutoff - 60000;
  t.mock.method(Date, "now", () => now);

  const row = listing("existing");
  let detailsRequested = 0;
  const adapter = {
    async listPage() { return page(row.id); },
    async fetchDetail(_url: string, id: string) {
      detailsRequested++;
      return listing(id, { lastSeen: new Date(now).toISOString(), priceRm: 900 });
    },
  };
  const first = fixture([row], adapter);
  assert.equal(await first.run({ maxPages: 1 }), "usable");
  assert.equal(detailsRequested, 0);
  assert.deepEqual(first.rows.get(row.id), row);

  now = cutoff + 60000;
  const second = fixture([...first.rows.values()], adapter);
  assert.equal(await second.run({ maxPages: 1 }), "usable");
  assert.equal(detailsRequested, 1);
  assert.equal(second.rows.get(row.id)?.priceRm, 900);
});

test("a failed write returns failure without claiming records were saved", async () => {
  const previous = listing("existing");
  const requested: string[] = [];
  const run = fixture([previous], {
    async listPage() { return page("new", "unusable", "never-requested"); },
    async fetchDetail(_url, id) {
      requested.push(id);
      return id === "unusable" ? null : listing(id);
    },
  });
  const originalWrite = run.store.upsertListings;
  run.store.upsertListings = async (rows) => {
    await originalWrite(rows);
    throw new Error("fictional lost acknowledgement");
  };
  assert.equal(await run.run({ maxPages: 1 }), "failed");
  assert.deepEqual(run.rows.get(previous.id), previous);
  assert.ok(run.rows.has("new"));
  assert.deepEqual(requested, ["new", "unusable"]);
  assert.match(run.messages.join("\n"), /storage write failed/);
  assert.doesNotMatch(run.messages.join("\n"), /storage: .* saved/);
});

test("verified rows are saved while a later detail request is still unresolved", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const nextRequest = Promise.withResolvers<void>();
  const nextListing = Promise.withResolvers<Listing>();
  const saved = Promise.withResolvers<void>();
  const run = fixture([], {
    async listPage() { return page("verified", "slow"); },
    async fetchDetail(_url, id) {
      if (id === "verified") return listing(id);
      nextRequest.resolve();
      return nextListing.promise;
    },
  });
  const originalWrite = run.store.upsertListings;
  run.store.upsertListings = async (rows) => {
    const counts = await originalWrite(rows);
    saved.resolve();
    return counts;
  };
  const status = run.run({ maxPages: 1 });
  await nextRequest.promise;
  assert.equal(run.rows.size, 0);
  t.mock.timers.tick(SCRAPE_WRITE_MAX_DELAY_MS);
  await saved.promise;
  assert.ok(run.rows.has("verified"));
  assert.equal(run.rows.has("slow"), false);
  nextListing.resolve(listing("slow"));
  assert.equal(await status, "usable");
  assert.ok(run.rows.has("slow"));
});

test("a timed write failure waits for the in-flight detail before closing and stops further work", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
  const nextRequest = Promise.withResolvers<void>();
  const nextListing = Promise.withResolvers<Listing>();
  const attempted = Promise.withResolvers<void>();
  const requested: string[] = [];
  let closed = false;
  let finished = false;
  const run = fixture([], {
    async listPage() { return page("verified", "slow", "unrequested"); },
    async fetchDetail(_url, id) {
      requested.push(id);
      if (id !== "slow") return listing(id);
      nextRequest.resolve();
      return nextListing.promise;
    },
    async close() { closed = true; },
  });
  run.store.upsertListings = async () => {
    attempted.resolve();
    throw new Error("fictional storage failure");
  };
  const status = run.run({ maxPages: 1 }).then((result) => {
    finished = true;
    return result;
  });
  await nextRequest.promise;
  t.mock.timers.tick(SCRAPE_WRITE_MAX_DELAY_MS);
  await attempted.promise;
  await setImmediate();
  assert.equal(closed, false);
  assert.equal(finished, false);
  nextListing.resolve(listing("slow"));
  assert.equal(await status, "failed");
  assert.equal(closed, true);
  assert.deepEqual(requested, ["verified", "slow"]);
  assert.deepEqual([...run.rows.values()], []);
});

test("fast details save in bounded batches", async () => {
  const ids = Array.from({ length: SCRAPE_WRITE_BATCH_SIZE + 1 }, (_, i) => `listing-${i}`);
  const run = fixture([], { async listPage() { return page(...ids); } });
  const batches: number[] = [];
  const originalWrite = run.store.upsertListings;
  run.store.upsertListings = async (rows) => {
    batches.push(rows.length);
    return originalWrite(rows);
  };

  assert.equal(await run.run({ maxPages: 1 }), "usable");
  assert.deepEqual(batches, [SCRAPE_WRITE_BATCH_SIZE, 1]);
  assert.equal(run.rows.size, ids.length);
});

test("dry run emits usable summary counts and omits listing fields and unexpected error payloads", async () => {
  const run = fixture([], {
    async listPage() { return page("fictional-private-id", "bad-detail"); },
    async fetchDetail(_url, id) {
      if (id === "bad-detail") throw new Error("fictional private error payload");
      return listing(id, { title: "Fictional private title", contactName: "Fictional contact" });
    },
  });
  run.store.upsertListings = async () => assert.fail("unexpected dry-run write");
  assert.equal(await run.run({ maxPages: 1, dryRun: true }), "partial");
  const output = run.messages.join("\n");
  assert.match(output, /1 would be saved \(RM 875–875\/month, valid map coordinates\)/);
  assert.doesNotMatch(output, /fictional|example\.test|KLCC|3\.1579/i);
  assert.equal(run.rows.size, 0);
});

test("browser parsers accept explicit empty payloads and reject missing or malformed ones", () => {
  const rooms = "kuala-lumpur/rooms-for-rent";
  const apartments = "kuala-lumpur/apartments-condos-for-rent";
  assert.deepEqual(parseMudahAds('{"props":{"pageProps":{"initialStore":{"ads":[]}}}}', rooms), []);
  assert.deepEqual(parseMudahAds('{"props":{"initialState":{"adListing":{"byID":{}}}}}', apartments), []);
  assert.deepEqual(parseSpeedHomeProperties('{"props":{"pageProps":{"propertyList":{"content":[]}}}}'), []);
  assert.throws(() => parseMudahAds('{"props":{"pageProps":{}}}', rooms), SourceError);
  assert.throws(() => parseMudahAds('{"props":{"initialState":{"adListing":{"byID":[]}}}}', apartments), SourceError);
  assert.throws(() => parseSpeedHomeProperties(null), SourceError);
  assert.throws(() => parseSpeedHomeProperties('{"props":{"pageProps":{"propertyList":{}}}}'), SourceError);
  assert.throws(() => parseSpeedHomeProperties("not JSON"), SourceError);
});

const roomDirectory = "kuala-lumpur/rooms-for-rent";
const originalCard = (id: string) => `https://www.mudah.my/fictional-room-${id}.htm`;
function directoryMarkup(count: number, cards: string, directory = roomDirectory) {
  const itemList = { "@type": "ItemList", url: "https://www.mudah.my/" + directory, numberOfItems: count,
    itemListElement: Array.from({ length: count }, () => ({ item: { "@type": "Offer" } })) };
  return `<script type="application/ld+json">${JSON.stringify([itemList])}</script>${cards}`;
}
function rentCard(id: string, amount: string, neighbourhood: string) {
  return `<a data-type="adlist_ad" data-listid="${id}" href="${originalCard(id)}">
    <div><span><span>${amount}</span><span>per month</span></span></div>
    <p>Fictional room</p><div><img src="/icon/location.svg"><p>Example building, ${neighbourhood}, Kuala Lumpur</p></div>
  </a>`;
}

test("Mudah city-only labels and legacy stadium-area pins cannot establish a station walk", () => {
  assert(isCityOnlyMudahArea(" KL City "));
  assert(isCityOnlyMudahArea("Kuala Lumpur"));
  assert.equal(isCityOnlyMudahArea("Kuala Lumpur City Centre"), false);
  const sourceId = "101";
  const pin = offsetAreaPin({ lat: 3.0526957, lng: 101.6925096 }, sourceId);
  const old = { source: "mudah" as const, sourceId, area: "KL City", ...pin, notes: "Pin is approximate (KL City area)." };
  assert(hasUnverifiedMudahPin(old));
  const editedText = { ...old, area: "TRX", notes: null };
  assert(hasUnverifiedMudahPin(editedText));
  assert.equal(hasUnverifiedMudahPin({ ...old, lat: 3.1424, lng: 101.7202 }), false);
  assert.equal(hasUnverifiedMudahPin({ ...old, source: "manual" }), false);
});

test("Mudah reads rent, neighbourhood, original link and photo from the same public ad", () => {
  const photo = "https://img.rnudah.com/example/fictional.jpg";
  const image = `<a data-type="adlist_ad" data-listid="102" href="${originalCard("102")}"><img src="${photo}"></a>`;
  const featured = rentCard("108", "RM 5,000", "Kepong").replace("adlist_ad", "featured_ad");
  const html = directoryMarkup(2, image + featured + rentCard("101", "RM 750", "Setapak")
    + rentCard("102", "RM 1,250.50", "Kepong"));
  const result = parseMudahDirectory(html, roomDirectory);
  assert.deepEqual(result.map((ad) => [ad?.listId, ad?.subject, ad?.monthlyRent, ad?.subareaName, ad?.adviewUrl, ad?.image]), [
    [101, "Fictional room", 750, "Setapak", originalCard("101"), undefined],
    [102, "Fictional room", 1250.5, "Kepong", originalCard("102"), photo],
  ]);
  assert.equal(result[1]?.regionName, "Kuala Lumpur");
  assert.equal(result[1]?.propertyTypeName, "Room");
  assert.equal(result[1]?.fromDirectoryCard, true);
});

test("Mudah distinguishes empty results from an incomplete or unrelated rental directory", () => {
  const empty = directoryMarkup(0, "");
  assert.deepEqual(parseMudahDirectory(empty, roomDirectory), []);
  assert.deepEqual(parseMudahDirectory(empty.replace('https://', 'https://www.mudah.myhttps://'), roomDirectory), []);
  assert.throws(() => parseMudahDirectory(empty.replace(roomDirectory, "kuala-lumpur/for-rent"), roomDirectory), SourceError);
  assert.deepEqual(parseMudahDirectory(empty.replace(roomDirectory, "cars") + empty, roomDirectory), []);
  assert.throws(() => parseMudahDirectory("<html></html>", roomDirectory), SourceError);
  assert.throws(() => parseMudahDirectory(directoryMarkup(0, rentCard("101", "RM 500", "Setapak")), roomDirectory), SourceError);
  const apartmentArea = "selangor/apartment-condominium-for-rent";
  const valid = rentCard("101", "RM 900", "Sentul");
  const bad = rentCard("102", "RM 800", "Setapak");
  for (const invalid of [
    bad.replace("per month", "per week"), bad.replace("RM 800", "Call for rent"),
    bad.replace("Setapak, Kuala Lumpur", ""), bad.replace(originalCard("102"), originalCard("103")),
    bad.replace("www.mudah.my", "example.test"), "",
  ]) {
    const rows = parseMudahDirectory(directoryMarkup(2, valid + invalid, apartmentArea), apartmentArea);
    assert.equal(rows[0]?.propertyTypeName, "Apartment / Condominium");
    assert.equal(rows[1], null);
  }
  const old = '<script id="__NEXT_DATA__">{"props":{"pageProps":{"initialStore":{"ads":[]}}}}</script>';
  assert.deepEqual(parseMudahDirectory(old, roomDirectory), []);
});

test("Mudah maps the retired apartment URL and verifies paging and search filters after navigation", () => {
  const next = mudahDirectoryUrl("selangor/apartments-condos-for-rent", 2);
  assert.equal(next.href, "https://www.mudah.my/selangor/apartment-condominium-for-rent?o=2");
  assert.equal(matchesMudahDirectory(next, new URL("https://www.mudah.my/selangor/for-rent?o=2")), false);
  const filter = mudahDirectoryUrl(roomDirectory + "?roommate_gender_id=2", 2);
  assert(matchesMudahDirectory(filter, new URL("https://www.mudah.my/" + roomDirectory + "?o=2&roommate_gender_id=2")));
  assert.equal(matchesMudahDirectory(filter, mudahDirectoryUrl(roomDirectory, 2)), false);
  assert.equal(matchesMudahDirectory(filter, mudahDirectoryUrl(roomDirectory + "?roommate_gender_id=2", 1)), false);
});

test("file upsert honors operator availability and favorites changed during a scrape", async () => {
  const cwd = process.cwd();
  const scratch = mkdtempSync(join(tmpdir(), "staykl-scraper-test-"));
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  try {
    process.chdir(scratch);
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_KEY;
    const { db, dbBackend } = await import("../../lib/db");
    assert.equal(dbBackend, "file");

    const hidden = listing("now-hidden", { isActive: true, isFav: false });
    const restored = listing("now-restored", { isActive: false, isFav: true });
    await db.createListing(hidden);
    await db.createListing(restored);

    const detailStarted = Promise.withResolvers<void>();
    const finishDetail = Promise.withResolvers<void>();
    const adapter: SourceAdapter = {
      name: "ibilik",
      async listPage() { return page(hidden.id, restored.id, "new"); },
      async fetchDetail(_url, id) {
        if (id === hidden.id) {
          detailStarted.resolve();
          await finishDetail.promise;
        }
        return listing(id, { priceRm: 900, isActive: id === hidden.id, isFav: id !== hidden.id });
      },
    };
    const status = scrapeSource(adapter, ["kuala-lumpur/kl-city-centre"],
      new Map([[hidden.id, hidden], [restored.id, restored]]), db,
      { maxPages: 1, refresh: true, dryRun: false },
      { log() {}, error() {} }
    );
    await detailStarted.promise;
    await db.updateListing(hidden.id, { isActive: false, isFav: true });
    await db.updateListing(restored.id, { isActive: true, isFav: false });
    finishDetail.resolve();
    assert.equal(await status, "usable");
    const persisted = new Map((await db.listListings()).map((row) => [row.id, row]));
    assert.deepEqual(persisted.get(hidden.id), { ...hidden, priceRm: 900, isActive: false, isFav: true });
    assert.deepEqual(persisted.get(restored.id), { ...restored, priceRm: 900, isActive: true, isFav: false });
    assert.deepEqual(persisted.get("new"), listing("new", { priceRm: 900, isActive: true, isFav: false }));
  } finally {
    if (url === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = url;
    if (key === undefined) delete process.env.SUPABASE_SERVICE_KEY;
    else process.env.SUPABASE_SERVICE_KEY = key;
    process.chdir(cwd);
    rmSync(scratch, { recursive: true, force: true });
  }
});
