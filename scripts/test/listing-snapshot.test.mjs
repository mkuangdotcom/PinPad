import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { validateListingSnapshot } from "../../atlas/lib/rental-sources.mjs";
import { publishSnapshot } from "../rental-sources/publish-snapshot.mjs";

const roomzUrl = "https://roomz.asia/my/rent/room/abcdef/fictional-room";
const photo = "https://roomz-my-production.oss-ap-southeast-3.aliyuncs.com/room_photos/1/2/Fictional--preview.jpg"
  + "?Expires=1799856000&OSSAccessKeyId=TESTKEY1&Signature=abc";
const roomz = (checkedAt, name = "Fictional Court · Middle room") => ({
  schemaVersion: 1, checkedAt,
  homes: [{
    id: "roomz-room-abcdef", kind: "listing", name, area: "Bukit Jalil", type: "Middle room", price: 750,
    lng: 101.69, lat: 3.058, source: { name: "Roomz", url: roomzUrl }, locationPrecision: "publisher",
    priceBasis: "Advertised monthly rent", photos: [photo], photoScope: "listing",
  }],
});
const speedhome = (checkedAt) => ({
  schemaVersion: 1, checkedAt,
  homes: [{
    id: "speedhome-42", kind: "listing", name: "Fictional SpeedHome flat", area: "Klang Valley", type: "Whole unit",
    price: 1400, lng: 101.712, lat: 3.157, source: { name: "SpeedHome", url: "https://speedhome.com/details/fictional-home-test123" },
    locationPrecision: "publisher", priceBasis: "Advertised monthly rent",
  }],
});

test("publishes listing facts and photos without phone numbers and keeps sources that were not refreshed", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pinpad-listing-snapshot-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const output = join(dir, "listings-snapshot.json");
  await writeFile(join(dir, "roomz.json"), JSON.stringify(roomz("2026-12-15T14:00:00.000Z", "Room 012-345 6789 Fictional Court 03-1234 5678 a@b.co")));
  await writeFile(join(dir, "speedhome.json"), JSON.stringify(speedhome("2026-12-14T09:00:00.000Z")));

  const first = await publishSnapshot(dir, output);
  assert.equal(first.snapshot.scrapedAt, "2026-12-15T14:00:00.000Z");
  assert.deepEqual(first.snapshot.sources.map((source) => [source.name, source.count]), [["SpeedHome", 1], ["Roomz", 1]]);
  const room = first.snapshot.homes.find((home) => home.source.name === "Roomz");
  assert.equal(room.name, "Room Fictional Court");
  assert.deepEqual(room.photos, [photo]);
  assert.equal(room.photoScope, "listing");

  // SpeedHome failed this time; its earlier listings stay with their own date.
  await rm(join(dir, "speedhome.json"));
  await writeFile(join(dir, "roomz.json"), JSON.stringify(roomz("2026-12-16T02:00:00.000Z")));
  const second = await publishSnapshot(dir, output);
  assert.equal(second.snapshot.scrapedAt, "2026-12-16T02:00:00.000Z");
  assert.deepEqual(second.snapshot.sources.find((source) => source.name === "SpeedHome"),
    { name: "SpeedHome", checkedAt: "2026-12-14T09:00:00.000Z", count: 1 });
  assert.match(second.report.join("\n"), /SpeedHome: kept 1 listings from 2026-12-14T09:00:00.000Z/);

  // An older local file never replaces newer published records.
  await writeFile(join(dir, "roomz.json"), JSON.stringify(roomz("2026-12-15T01:00:00.000Z", "Older name")));
  const third = await publishSnapshot(dir, output);
  assert.equal(third.snapshot.homes.find((home) => home.source.name === "Roomz").name, "Fictional Court · Middle room");
  validateListingSnapshot(JSON.parse(await readFile(output, "utf8")));
});

test("rejects published snapshots with phone numbers, unknown sources or wrong counts", () => {
  const home = { ...roomz("2026-12-15T14:00:00.000Z").homes[0] };
  const valid = {
    schemaVersion: 1, scrapedAt: "2026-12-15T14:00:00.000Z",
    sources: [{ name: "Roomz", checkedAt: "2026-12-15T14:00:00.000Z", count: 1 }], homes: [home],
  };
  validateListingSnapshot(valid);
  validateListingSnapshot({ ...valid, homes: [{ ...home, name: "Fictional Residence @ Bukit Jalil" }] });
  const withoutPhotos = { ...home };
  delete withoutPhotos.photos;
  delete withoutPhotos.photoScope;
  validateListingSnapshot({ ...valid, homes: [withoutPhotos] });
  const mudah = {
    id: "mudah-42", kind: "listing", name: "Fictional Mudah room", area: "TTDI", type: "Small room",
    price: 650, lng: 101.625, lat: 3.15041, source: { name: "Mudah", url: "https://www.mudah.my/fictional-room-42.htm" },
    locationPrecision: "area", priceBasis: "Advertised monthly rent",
  };
  validateListingSnapshot({
    schemaVersion: 1, scrapedAt: "2026-12-15T14:00:00.000Z",
    sources: [{ name: "Mudah", checkedAt: "2026-12-15T14:00:00.000Z", count: 1 }], homes: [mudah],
  });
  for (const broken of [
    { ...valid, homes: [{ ...home, name: "Call 0123456789" }] },
    { ...valid, homes: [{ ...home, name: "Call 03-1234 5678" }] },
    { ...valid, homes: [{ ...home, name: "Fictional room +6012-345 6789" }] },
    { ...valid, homes: [{ ...home, area: "Bukit Jalil 012 345 6789" }] },
    { ...valid, homes: [{ ...home, name: "Email fictional.owner@example.com" }] },
    { ...valid, sources: [{ ...valid.sources[0], count: 2 }] },
    { ...valid, sources: [{ ...valid.sources[0], name: "Facebook" }] },
    { ...valid, sources: [{ ...valid.sources[0], checkedAt: "2026-12-16T00:00:00.000Z" }] },
    { ...valid, sources: [] },
  ]) assert.throws(() => validateListingSnapshot(broken));
});
