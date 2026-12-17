import assert from "node:assert/strict";
import test from "node:test";
import { malaysiaDay, validateRentalSources } from "../../atlas/lib/rental-sources.mjs";

const programme = {
  id: "dbkl-test", name: "Fictional project", area: "Test district", type: "Public housing",
  price: 100, lng: 101.7, lat: 3.1, kind: "programme", priceBasis: "Test scheme rate",
  locationPrecision: "development", source: { name: "DBKL", url: "https://www.dbkl.gov.my/example" },
};
const listing = {
  ...programme, id: "sepang-test", kind: "listing", closesOn: "2027-01-15",
  source: { name: "MPSepang", url: "https://epharta.mpsepang.gov.my/home/advertisement_premis#:~:text=Test" },
};
const wrap = (...homes) => ({ schemaVersion: 1, checkedAt: "2026-12-11T17:10:00Z", homes });

test("accept only the intended public fields, publisher and record type", () => {
  assert.deepEqual(validateRentalSources(wrap(programme), "programme"), wrap(programme));
  assert.deepEqual(validateRentalSources(wrap(listing), "listing"), wrap(listing));
  for (const bad of [
    { ...programme, contactName: "example" }, { ...programme, source: { ...programme.source, contact: "example" } },
    { ...programme, lng: null }, { ...programme, price: -1 }, { ...programme, lat: 40 },
    { ...programme, source: { name: "DBKL", url: "https://example.org/example" } },
    { ...programme, source: { name: "DBKL", url: "https://user@www.dbkl.gov.my/example" } }, listing,
  ]) assert.throws(() => validateRentalSources(wrap(bad), "programme"));
  assert.throws(() => validateRentalSources(wrap(programme, programme), "programme"));
  assert.throws(() => validateRentalSources({ ...wrap(programme), raw: [] }, "programme"));
});

test("expired or absent notices are compatible with a valid empty result", () => {
  assert.equal(validateRentalSources(wrap(), "listing").homes.length, 0);
  assert.throws(() => validateRentalSources(wrap(), "programme"));
  assert.throws(() => validateRentalSources(wrap({ ...listing, closesOn: "2026-02-30" }), "listing"));
  assert.throws(() => validateRentalSources(wrap({ ...listing, source: {name: "MPSepang", url: "https://epharta.mpsepang.gov.my/elsewhere"} }), "listing"));
  assert.equal(malaysiaDay(new Date("2027-01-15T15:59:59Z")), "2027-01-15");
  assert.equal(malaysiaDay(new Date("2027-01-15T16:00:00Z")), "2027-01-16");
});

const market = {
  ...programme, id: "belive-test", name: "Example room", kind: "listing",
  priceBasis: "Advertised starting monthly price, including charges. Rent varies with the tenancy term.",
  source: { name: "BeLive", url: "https://www.belive.asia/booking-v2/fictional-room" },
};

test("local market rooms expire independently of council closing dates", async (t) => {
  const { mkdtemp, writeFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { readLocalNotices } = await import("../../atlas/lib/local-notices.mjs");
  const dir = await mkdtemp(join(tmpdir(), "rental-sources-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const missing = await readLocalNotices(dir);
  assert.equal(missing.checkedAt, null);
  assert.deepEqual(missing.sources.map((source) => source.status), ["missing", "missing", "missing", "missing", "missing", "missing"]);
  const now = new Date("2026-12-11T17:11:00Z");
  await writeFile(join(dir, "sepang.last-failure.json"), JSON.stringify({ attemptedAt: "2026-12-11T17:09:00Z" }));
  const failure = await readLocalNotices(dir, now);
  assert.equal(failure.checkedAt, null);
  assert.deepEqual(failure.sources.map((s) => s.status), ["missing", "failed", "missing", "missing", "missing", "missing"]);
  await writeFile(join(dir, "sepang.json"), JSON.stringify(wrap()));
  const empty = await readLocalNotices(dir, now);
  assert.deepEqual(empty.sources.map((s) => s.status), ["missing", "available", "missing", "missing", "missing", "missing"]);
  assert.equal(empty.homes.length, 0);
  await writeFile(join(dir, "belive.json"), JSON.stringify(wrap(market)));
  await writeFile(join(dir, "sepang.json"), JSON.stringify(wrap(listing)));
  const all = await readLocalNotices(dir, new Date("2026-12-11T17:11:00Z"));
  assert.deepEqual(all.homes.map((home) => home.source.name), ["BeLive", "MPSepang"]);
  assert.equal(all.homes[0].priceBasis, "Advertised starting monthly price. Rent varies with the tenancy term.");
  assert.equal(all.sources[0].freshThrough, all.homes[0].freshThrough);
  assert.equal(all.homes[0].freshThrough, "2026-12-14T17:10:00.000Z");
  assert.equal(all.homes[0].checkedAt, wrap().checkedAt);
  assert.deepEqual(all.sources.map((s) => s.status), ["available", "available", "missing", "missing", "missing", "missing"]);
  await writeFile(join(dir, "belive.last-failure.json"), JSON.stringify({ attemptedAt: now.toISOString() }));
  const partial = await readLocalNotices(dir, now);
  assert.equal(partial.homes.length, 2);
  assert.equal(partial.sources[0].status, "failed");
  assert.equal((await readLocalNotices(dir, new Date(all.homes[0].freshThrough))).sources[0].status, "stale");
  assert.equal((await readLocalNotices(dir, new Date(all.homes[0].freshThrough))).homes.length, 1);
  assert.equal((await readLocalNotices(dir, new Date("2027-01-15T15:59:59Z"))).homes.length, 1);
  assert.equal((await readLocalNotices(dir, new Date("2027-01-15T16:00:00Z"))).homes.length, 0);
  assert.throws(() => validateRentalSources(wrap({ ...market, photo: "invalid" }), "listing"));
  assert.throws(() => validateRentalSources(wrap({ ...market, source: { ...market.source, url: "https://www.belive.asia/user/profile" } }), "listing"));
});


test("limits local listing photos to the publisher and keeps programme exports media-free", () => {
  const photo = "https://d22mswjtbctm8c.cloudfront.net/Malaysia/production/general/room-a.jpg";
  const withPhoto = { ...market, photos: [photo], photoScope: "room-type" };
  assert.equal(validateRentalSources(wrap(withPhoto), "listing").homes[0].photos[0], photo);
  for (const bad of [
    { ...withPhoto, photos: ["https://example.org/room.jpg"] },
    { ...withPhoto, photos: [photo + "?token=private"] },
    { ...withPhoto, photos: [photo, photo] },
    { ...withPhoto, photoScope: "notice" },
    { ...listing, photos: [photo], photoScope: "notice" },
  ]) assert.throws(() => validateRentalSources(wrap(bad), "listing"));
  assert.throws(() => validateRentalSources(wrap({ ...programme, photos: [photo], photoScope: "building" }), "programme"));
  const mudahPhoto = "https://img.rnudah.com/example/fictional.jpg";
  const mudah = {
    ...programme, id: "mudah-42", name: "Fictional Mudah room", kind: "listing",
    locationPrecision: "area", priceBasis: "Advertised monthly rent",
    source: { name: "Mudah", url: "https://www.mudah.my/fictional-room-42.htm" },
    photos: [mudahPhoto], photoScope: "listing",
  };
  assert.equal(validateRentalSources(wrap(mudah), "listing").homes[0].photos[0], mudahPhoto);
  assert.throws(() => validateRentalSources(wrap({ ...mudah, locationPrecision: "publisher" }), "listing"));
});
