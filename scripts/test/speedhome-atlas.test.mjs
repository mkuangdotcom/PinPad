import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { readLocalNotices } from "../../atlas/lib/local-notices.mjs";
import { validateRentalSources } from "../../atlas/lib/rental-sources.mjs";
import { refreshSpeedHome } from "../rental-sources/speedhome.mts";
import adapterModule from "../adapters/speedhome.ts";

const url = "https://speedhome.com/details/fictional-home-test123";
const image = "https://image.speedhome.com/speedrent-backend/images/property/TEST123/fixture-medium.jpg";

test("uses the original card URL when titles differ and rejects an ambiguous property code", () => {
  const links = adapterModule.speedHomeDetailLinks([url, url, "https://elsewhere.test/details/bad-234"]);
  assert.equal(links.get("test123"), url);
  assert.equal(links.has("234"), false);
  assert.equal(adapterModule.speedHomeDetailLinks([url, url.replace("fictional", "other"), url]).get("test123"), null);
});

test("keeps one local record per ad and the last successful refresh if a page breaks", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pinpad-speedhome-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "speedhome.json");
  const adapter = {
    async listPage() {
      return { itemCount: 2, links: [{ sourceId: "42", url }, { sourceId: "71", url }] };
    },
    async fetchDetail(link, id) {
      return {
        sourceId: id, title: "Fictional apartment", area: null, roomType: "unit", priceRm: 1350,
        lat: id === "42" ? 3.157 : 5.41, lng: 101.712, url: link, availableFrom: "2099-01-01",
        photos: [image, image, "https://example.com/photo.jpg"], notes: "private note", contactName: "private field",
      };
    },
  };
  const snapshot = await refreshSpeedHome(file, adapter);
  assert.deepEqual(snapshot.homes, [{
    id: "speedhome-42", kind: "listing", name: "Fictional apartment", area: "Klang Valley",
    type: "Whole unit", price: 1350, lng: 101.712, lat: 3.157, source: { name: "SpeedHome", url },
    locationPrecision: "publisher", priceBasis: "Advertised monthly rent",
    availableFrom: "2099-01-01", photos: [image], photoScope: "listing",
  }]);
  for (const changes of [
    { source: { name: "SpeedHome", url: url.replace("/details/", "/rent/") } },
    { id: "belive-42" }, { photoScope: "notice" }, { availableFrom: "2099-02-30" },
  ]) assert.throws(() => validateRentalSources({ ...snapshot, homes: [{ ...snapshot.homes[0], ...changes }] }, "listing"));
  assert.throws(() => validateRentalSources(snapshot, "programme"));

  const previous = await readFile(file, "utf8");
  await assert.rejects(refreshSpeedHome(file, {
    ...adapter, async listPage(_area, page) {
      if (page === 2) throw Error("directory unavailable");
      return adapter.listPage();
    },
  }), /directory unavailable/);
  assert.equal(await readFile(file, "utf8"), previous);
  const checked = new Date(snapshot.checkedAt);
  const fresh = await readLocalNotices(dir, checked);
  assert.deepEqual(fresh.homes.map((home) => home.id), ["speedhome-42"]);
  const expired = await readLocalNotices(dir, new Date(checked.valueOf() + 72 * 3600_000));
  assert.equal(expired.homes.length, 0);
  const source = expired.sources.find((s) => s.name === "SpeedHome");
  assert.equal(source.status, "stale");
  assert.equal(source.lastCount, 1);

  const empty = await refreshSpeedHome(file, { ...adapter, async listPage() { return { itemCount: 0, links: [] }; } });
  assert.deepEqual(empty.homes, []);
});
