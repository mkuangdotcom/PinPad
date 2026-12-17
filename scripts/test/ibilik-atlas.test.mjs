import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { readLocalNotices } from "../../atlas/lib/local-notices.mjs";
import { validateRentalSources } from "../../atlas/lib/rental-sources.mjs";
import { refreshIBilik } from "../rental-sources/ibilik.mts";

const sourceId = "019aeae2-0000-7000-8000-000000000001";
const url = `https://www.ibilik.com/room-rentals/${sourceId}/fictional-single-room-in-ttdi`;
const photo = "https://legacy-assets.ibilik.com/production/images/rooms/1/1_1_ori.jpeg";
const addressedId = "019aeae2-0000-7000-8000-000000000002";
const addressedUrl = `https://www.ibilik.com/room-rentals/${addressedId}/fictional-master-room`;

function row(id, link, extra = {}) {
  return {
    sourceId: id, title: "Fictional single room in TTDI", area: "TTDI", roomType: "small",
    priceRm: 550, lat: 3.15041, lng: 101.625, url: link, pinPrecision: "area",
    photos: [photo, photo, "https://example.com/photo.jpg"], phone: "+60123456789",
    contactName: "Fictional Owner", ...extra,
  };
}

test("marks ads without an address as area pins and keeps a building pin when the ad has one", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pinpad-ibilik-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "ibilik.json");
  const adapter = {
    async listPage(_area, page) {
      if (page > 1) return { itemCount: 0, links: [] };
      return {
        itemCount: 3,
        links: [
          { sourceId, url },
          { sourceId: addressedId, url: addressedUrl },
          { sourceId: "019aeae2-0000-7000-8000-000000000003", url: "https://www.ibilik.com/room-rentals/019aeae2-0000-7000-8000-000000000003/outside" },
        ],
      };
    },
    async fetchDetail(link, id) {
      if (id.endsWith("3")) return { ...row(id, link), lat: 5.41 };
      if (id === addressedId) return row(id, link, { pinPrecision: null, roomType: "master", title: "Fictional master room" });
      return row(id, link);
    },
  };
  const { snapshot, reused } = await refreshIBilik(file, adapter, ["kuala-lumpur/ttdi"]);
  assert.equal(reused, 0);
  assert.deepEqual(snapshot.homes, [{
    id: "ibilik-" + sourceId, kind: "listing", name: "Fictional single room in TTDI", area: "TTDI",
    type: "Small room", price: 550, lng: 101.625, lat: 3.15041, source: { name: "iBilik", url },
    locationPrecision: "area", priceBasis: "Advertised monthly rent",
    photos: [photo], photoScope: "listing",
  }, {
    id: "ibilik-" + addressedId, kind: "listing", name: "Fictional master room", area: "TTDI",
    type: "Master room", price: 550, lng: 101.625, lat: 3.15041, source: { name: "iBilik", url: addressedUrl },
    locationPrecision: "publisher", priceBasis: "Advertised monthly rent",
    photos: [photo], photoScope: "listing",
  }]);
  for (const changes of [
    { source: { name: "iBilik", url: url.replace("/room-rentals/", "/locations/") } },
    { id: "belive-" + sourceId }, { photoScope: "notice" },
  ]) assert.throws(() => validateRentalSources({ ...snapshot, homes: [{ ...snapshot.homes[0], ...changes }] }, "listing"));

  const previous = await readFile(file, "utf8");
  await assert.rejects(refreshIBilik(file, {
    ...adapter, async listPage() { throw Error("directory unavailable"); },
  }, ["kuala-lumpur/ttdi"]), /directory unavailable/);
  assert.equal(await readFile(file, "utf8"), previous);
  const checked = new Date(snapshot.checkedAt);
  const fresh = await readLocalNotices(dir, checked);
  assert.equal(fresh.homes.filter((home) => home.source.name === "iBilik").length, 2);
  const expired = await readLocalNotices(dir, new Date(checked.valueOf() + 72 * 3600_000));
  assert.equal(expired.homes.filter((home) => home.source.name === "iBilik").length, 0);
  const source = expired.sources.find((s) => s.name === "iBilik");
  assert.equal(source.status, "stale");
  assert.equal(source.lastCount, 2);

  await writeFile(file, previous);
  const { snapshot: again, reused: reusedAgain } = await refreshIBilik(file, {
    ...adapter,
    async listPage(_area, page) {
      if (page > 1) return { itemCount: 0, links: [] };
      return { itemCount: 2, links: [{ sourceId, url }, { sourceId: addressedId, url: addressedUrl }] };
    },
    async fetchDetail() { throw Error("should reuse recent details"); },
  }, ["kuala-lumpur/ttdi"]);
  assert.equal(reusedAgain, 2);
  assert.equal(again.homes.length, 2);
});

test("clips a long title on a character boundary", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pinpad-ibilik-clip-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const title = "x".repeat(118) + "𝕀" + "yyyy";
  const { snapshot } = await refreshIBilik(join(dir, "ibilik.json"), {
    async listPage(_area, page) {
      return page > 1 ? { itemCount: 0, links: [] } : { itemCount: 1, links: [{ sourceId, url }] };
    },
    async fetchDetail(link, id) {
      return row(id, link, { title, pinPrecision: null });
    },
  }, ["kuala-lumpur/ttdi"]);
  const name = snapshot.homes[0].name;
  assert.equal([...name].length, 120);
  assert.equal(name.endsWith("…"), true);
  assert.equal(name.includes("𝕀"), true);
  JSON.parse(JSON.stringify(snapshot));
});
