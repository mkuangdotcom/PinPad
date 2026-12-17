import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { readLocalNotices } from "../../atlas/lib/local-notices.mjs";
import { validateRentalSources } from "../../atlas/lib/rental-sources.mjs";
import { MUDAH_ATLAS_AREAS, refreshMudah } from "../rental-sources/mudah.mts";

const url = "https://www.mudah.my/fictional-room-42.htm";
const image = "https://img.rnudah.com/example/fictional.jpg";

test("atlas Mudah refresh uses unfiltered KL and Selangor directories", () => {
  assert.deepEqual(MUDAH_ATLAS_AREAS, [
    "kuala-lumpur/rooms-for-rent",
    "kuala-lumpur/apartment-condominium-for-rent",
    "selangor/rooms-for-rent",
    "selangor/apartment-condominium-for-rent",
  ]);
});

test("keeps neighbourhood pins without contact details and skips ads outside the map", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pinpad-mudah-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "mudah.json");
  const adapter = {
    async listPage(area, page) {
      if (page > 1) return { itemCount: 0, links: [] };
      return {
        itemCount: 2,
        links: [{ sourceId: "42", url }, { sourceId: "71", url: "https://www.mudah.my/fictional-room-71.htm" }],
      };
    },
    async fetchDetail(link, id) {
      return {
        sourceId: id, title: "Fictional room 012-345 6789", area: "TTDI", roomType: "small", priceRm: 650,
        lat: id === "42" ? 3.15041 : 5.41, lng: 101.625, url: link, pinPrecision: "area",
        photos: [image, image, "https://example.com/photo.jpg"], notes: "private note",
        contactName: "private field", phone: "+60123456789",
      };
    },
  };
  const snapshot = await refreshMudah(file, adapter);
  assert.deepEqual(snapshot.homes, [{
    id: "mudah-42", kind: "listing", name: "Fictional room", area: "TTDI",
    type: "Small room", price: 650, lng: 101.625, lat: 3.15041, source: { name: "Mudah", url },
    locationPrecision: "area", priceBasis: "Advertised monthly rent",
    photos: [image], photoScope: "listing",
  }]);
  for (const changes of [
    { source: { name: "Mudah", url: url.replace(".htm", "/chat") } },
    { id: "speedhome-42" }, { photoScope: "notice" }, { locationPrecision: "publisher" },
  ]) assert.throws(() => validateRentalSources({ ...snapshot, homes: [{ ...snapshot.homes[0], ...changes }] }, "listing"));
  assert.throws(() => validateRentalSources(snapshot, "programme"));

  const previous = await readFile(file, "utf8");
  await assert.rejects(refreshMudah(file, {
    ...adapter, async listPage() { throw Error("directory unavailable"); },
  }), /directory unavailable/);
  assert.equal(await readFile(file, "utf8"), previous);
  const checked = new Date(snapshot.checkedAt);
  const fresh = await readLocalNotices(dir, checked);
  assert.deepEqual(fresh.homes.filter((home) => home.source.name === "Mudah").map((home) => home.id), ["mudah-42"]);
  const expired = await readLocalNotices(dir, new Date(checked.valueOf() + 72 * 3600_000));
  assert.equal(expired.homes.filter((home) => home.source.name === "Mudah").length, 0);
  const source = expired.sources.find((s) => s.name === "Mudah");
  assert.equal(source.status, "stale");
  assert.equal(source.lastCount, 1);
});
