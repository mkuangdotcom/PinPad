import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs, { type PathLike } from "node:fs";
import { createRequire, syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout } from "node:timers/promises";
import { promisify } from "node:util";
import type { Listing, PricePoint } from "../../lib/types";

const firstSeen = "2026-12-01T00:00:00.000Z";
const lastSeen = "2026-12-02T00:00:00.000Z";

function listing(patch: Partial<Listing> = {}): Listing {
  return {
    id: "fictional-original",
    source: "ibilik",
    sourceId: "fictional-index-key",
    url: "https://example.test/fictional-room",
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
    contactName: "Fictional agent",
    notes: null,
    firstSeen,
    lastSeen: firstSeen,
    isActive: false,
    isFav: true,
    ...patch,
  };
}

test("local listings and price history migrate together and retry a failed commit without duplicates", async (t) => {
  const cwd = process.cwd();
  const scratch = fs.mkdtempSync(join(tmpdir(), "staykl-file-prices-test-"));
  const data = join(fs.realpathSync(scratch), ".data");
  const snapshot = join(data, "listings-store.json");
  const legacyListings = join(data, "listings.json");
  const legacyHistory = join(data, "price-history.json");
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  try {
    process.chdir(scratch);
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_KEY;
    const { db, dbBackend } = await import("../../lib/db");
    assert.equal(dbBackend, "file");
    const original = listing();
    const history: PricePoint[] = [{ listingId: original.id, priceRm: 875, seenAt: firstSeen }];
    fs.mkdirSync(data);
    fs.writeFileSync(legacyListings, JSON.stringify([original]));
    fs.writeFileSync(legacyHistory, JSON.stringify(history));
    assert.deepEqual(await db.listListings(), [original]);
    assert.deepEqual(await db.listPriceHistory(), history);
    assert.equal(fs.existsSync(snapshot), false);

    const updated = listing({
      id: "fictional-refreshed",
      priceRm: 900,
      contactName: null,
      firstSeen: lastSeen,
      lastSeen,
      isActive: true,
      isFav: false,
    });
    const created = listing({ id: "fictional-new", sourceId: "fictional-second", firstSeen: lastSeen, lastSeen });
    const batch = [updated, created];
    const changed = { ...original, priceRm: 900, lastSeen };
    const added = { ...created, isActive: true, isFav: false };
    const savedHistory = [
      ...history,
      { listingId: original.id, priceRm: 900, seenAt: lastSeen },
      { listingId: created.id, priceRm: created.priceRm, seenAt: lastSeen },
    ];

    // An unreadable legacy history must leave the old listings intact.
    fs.unlinkSync(legacyHistory);
    fs.mkdirSync(legacyHistory);
    await assert.rejects(db.upsertListings(batch), { code: "EISDIR" });
    assert.deepEqual(await db.listListings(), [original]);
    assert.equal(fs.existsSync(snapshot), false);
    fs.rmdirSync(legacyHistory);
    fs.writeFileSync(legacyHistory, JSON.stringify(history));

    // Fail the atomic replacement after both tables have been staged.
    const rename = fs.renameSync;
    let staged: unknown;
    const commit = t.mock.method(fs, "renameSync", (from: PathLike, to: PathLike) => {
      if (to !== snapshot) return rename(from, to);
      staged = JSON.parse(fs.readFileSync(from, "utf8"));
      throw new Error("fictional commit failure");
    });
    syncBuiltinESMExports();
    try {
      await assert.rejects(db.upsertListings(batch), /fictional commit failure/);
    } finally {
      commit.mock.restore();
      syncBuiltinESMExports();
    }
    assert.deepEqual(staged, { listings: [changed, added], priceHistory: savedHistory });
    assert.deepEqual(await db.listListings(), [original]);
    assert.deepEqual(await db.listPriceHistory(), history);
    assert.deepEqual(fs.readdirSync(data).sort(), ["listings.json", "price-history.json"]);

    assert.deepEqual(await db.upsertListings(batch), { created: 1, updated: 1 });
    assert.deepEqual(await db.upsertListings(batch), { created: 0, updated: 2 });
    assert.deepEqual(await db.listListings(), [changed, added]);
    assert.deepEqual(await db.listPriceHistory(), savedHistory);
    assert.equal(JSON.parse(fs.readFileSync(legacyListings, "utf8"))[0].priceRm, 875);

    // Existing local APIs write the migrated store and retain price history.
    await db.upsertListings([original]);
    assert.deepEqual(await db.listListings(), [changed, added]);
    assert.deepEqual(await db.listPriceHistory(), savedHistory);

    const manual = listing({ id: "fictional-manual", source: "manual", sourceId: "fictional-manual" });
    await db.createListing(manual);
    await db.updateListing(original.id, { isActive: true, isFav: false });
    const extraPoint = { listingId: manual.id, priceRm: manual.priceRm, seenAt: lastSeen };
    await db.addPricePoints([extraPoint]);
    await db.deleteListing(manual.id);
    assert.deepEqual(await db.listListings(), [{ ...changed, isActive: true, isFav: false }, added]);
    assert.deepEqual(await db.listPriceHistory(), [...savedHistory, extraPoint]);
  } finally {
    if (url === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = url;
    if (key === undefined) delete process.env.SUPABASE_SERVICE_KEY;
    else process.env.SUPABASE_SERVICE_KEY = key;
    process.chdir(cwd);
    fs.rmSync(scratch, { recursive: true, force: true });
  }
});

test("separate admin and scraper processes preserve both updates and release the snapshot lock", async () => {
  const project = process.cwd();
  const loader = createRequire(join(project, "package.json")).resolve("tsx");
  const scratch = fs.mkdtempSync(join(tmpdir(), "staykl-file-lock-test-"));
  const snapshot = join(scratch, ".data", "listings-store.json");
  const lock = `${snapshot}.lock`;
  const adminPrepared = join(scratch, "admin-prepared");
  const allowAdminCommit = join(scratch, "allow-admin-commit");
  const scraperWaiting = join(scratch, "scraper-waiting");
  const before = listing({ isActive: true, isFav: false });
  const history = [{ listingId: before.id, priceRm: before.priceRm, seenAt: firstSeen }];
  const workers: Promise<unknown>[] = [];
  const run = promisify(execFile);

  // Pause the admin at rename, after it read and staged its snapshot. The
  // scraper signals when its first lock attempt finds the admin's lock.
  const worker = `
    import fs from "node:fs";
    import { syncBuiltinESMExports } from "node:module";
    import { pathToFileURL } from "node:url";
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_KEY;
    const [role, modulePath, json] = process.argv.slice(1);
    const row = JSON.parse(json);
    if (role === "admin") {
      const rename = fs.renameSync;
      fs.renameSync = (from, to) => {
        if (String(to).endsWith("listings-store.json")) {
          fs.writeFileSync("admin-prepared", "");
          const gate = new Int32Array(new SharedArrayBuffer(4));
          const deadline = Date.now() + 5000;
          while (!fs.existsSync("allow-admin-commit")) {
            if (Date.now() > deadline) throw new Error("admin gate timed out");
            Atomics.wait(gate, 0, 0, 10);
          }
        }
        return rename(from, to);
      };
      syncBuiltinESMExports();
    } else if (role === "scraper") {
      const mkdir = fs.mkdir;
      fs.mkdir = (path, options, callback) => {
        if (!String(path).endsWith("listings-store.json.lock") || typeof options !== "function") {
          return mkdir(path, options, callback);
        }
        return mkdir(path, (error) => {
          if (error?.code === "EEXIST") fs.writeFileSync("scraper-waiting", "");
          options(error);
        });
      };
    }
    const mod = await import(pathToFileURL(modulePath).href);
    const { db } = mod.default ?? mod;
    if (role === "admin") await db.updateListing(row.id, { isActive: false, isFav: true });
    else await db.upsertListings([row]);
  `;

  function start(role: string, row: Listing) {
    const started = run(process.execPath, [
      "--import", loader, "--input-type=module", "-e", worker,
      role, join(project, "lib", "db.ts"), JSON.stringify(row),
    ], { cwd: scratch, timeout: 6000 });
    workers.push(started);
    return started;
  }

  async function waitForMarker(marker: string, writer: Promise<unknown>) {
    while (!fs.existsSync(marker)) {
      await Promise.race([
        writer.then(() => assert.fail(`writer finished before signaling ${marker}`)),
        setTimeout(10),
      ]);
    }
  }

  try {
    fs.mkdirSync(join(scratch, ".data"));
    fs.writeFileSync(snapshot, JSON.stringify({ listings: [before], priceHistory: history }));
    const admin = start("admin", before);
    await waitForMarker(adminPrepared, admin);
    assert.ok(fs.existsSync(lock));
    const updated = { ...before, priceRm: 900, lastSeen };
    const scraper = start("scraper", updated);
    await waitForMarker(scraperWaiting, scraper);
    assert.deepEqual(JSON.parse(fs.readFileSync(snapshot, "utf8")), {
      listings: [before],
      priceHistory: history,
    });
    fs.writeFileSync(allowAdminCommit, "");
    await Promise.all([admin, scraper]);
    const expected = {
      listings: [{ ...updated, isActive: false, isFav: true }],
      priceHistory: [...history, { listingId: before.id, priceRm: 900, seenAt: lastSeen }],
    };
    assert.deepEqual(JSON.parse(fs.readFileSync(snapshot, "utf8")), expected);
    assert.equal(fs.existsSync(lock), false);

    // Recover an expired lock left by a crashed process.
    fs.mkdirSync(lock);
    const expired = new Date(Date.now() - 60_000);
    fs.utimesSync(lock, expired, expired);
    await start("retry", updated);
    assert.deepEqual(JSON.parse(fs.readFileSync(snapshot, "utf8")), expected);
    assert.equal(fs.existsSync(lock), false);
  } finally {
    fs.writeFileSync(allowAdminCommit, "");
    await Promise.allSettled(workers);
    fs.rmSync(scratch, { recursive: true, force: true });
  }
});
