import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readLocalNotices } from "../../atlas/lib/local-notices.mjs";
import { validateRentalSources } from "../../atlas/lib/rental-sources.mjs";
import { parseListing, parseSearchPage, refreshRoomz, searchUrl } from "../rental-sources/roomz.mjs";

const location = "Bukit Jalil, WP Kuala Lumpur";
const roomUrl = "https://roomz.asia/my/rent/room/abcdef/fictional-middle-room-near-lrt";
const unitUrl = "https://roomz.asia/my/rent/property/ghijkl/fictional-condo-unit";
const photo = "https://roomz-my-production.oss-ap-southeast-3.aliyuncs.com/room_photos/1/2/Fictional-metaZm9v%3D--preview.jpg"
  + "?Expires=1799856000&OSSAccessKeyId=TESTKEY1&Signature=abc%2Fdef%3D";

function feature(label: string, value: string) {
  return `<!-- ${label} -->\n<div class="flex"><i class="fa-bed"></i><span class="font-medium">${value}</span></div>`;
}

function listing({ kind = "room", headline = "Fictional middle room near LRT", price = "RM&nbsp;1,250.00", lat = "3.0581",
  land = "For Residential", roomType = "Middle Room", poi = "Fictional Court" } = {}) {
  const poiData = poi ? `poiData: { id: 1, name: '${poi.replace("'", "\\'")}', address: 'Fictional Court, Bukit Jalil' }` : "";
  return `<h1>${headline}</h1>
    <div class="text-2xl">${price}<span class="font-normal">/&nbsp;month</span></div>
    <a href="${photo.replaceAll("&", "&amp;")}" data-fancybox="${kind}-gallery"></a>
    <a href="${photo.replaceAll("&", "&amp;")}" data-fancybox="${kind}-gallery"></a>
    <a href="https://example.com/photo.jpg" data-fancybox="${kind}-gallery"></a>
    ${feature("Building Type", "Condominium")}${feature("Land Title", land)}${kind === "room" ? feature("Room Type", roomType) : ""}
    <script>
      const latitude = ${lat};
      const longitude = 101.6912;
      const listingData = { headline: 'x', address: 'WP Kuala Lumpur', city: 'Bukit Jalil', state: 'WP Kuala Lumpur', ${poiData} };
    </script>
    <div>Nearby Listings RM&nbsp;99.00 <span>/&nbsp;month</span></div>`;
}

function search(links: string[], kind = "room") {
  const empty = `No ${kind === "room" ? "Room" : "Property"} Listings found for the given search criteria.`;
  return `<main>${links.map((link) => `<a href="${link}">ad</a><a href="${link}">again</a>`).join("") || empty}
    <a href="https://roomz.asia/my/rent/car_park/mnopqr/fictional-car-park">car park</a></main>`;
}

test("reads Roomz search links for one listing kind and recognises the end of results", () => {
  assert.equal(searchUrl("room", location, 2),
    "https://roomz.asia/my/rent/room/search?location=Bukit%20Jalil%2C%20WP%20Kuala%20Lumpur&page=2");
  assert.deepEqual(parseSearchPage(search([roomUrl, unitUrl]), "room"), [{ sourceId: "abcdef", url: roomUrl }]);
  assert.deepEqual(parseSearchPage(search([], "property"), "property"), []);
  assert.throws(() => parseSearchPage("<main>Please verify you are human</main>", "room"), /Unrecognised Roomz search page/);
});

test("keeps the monthly rent, publisher pin, building and signed listing photos", () => {
  assert.deepEqual(parseListing(listing(), roomUrl, "abcdef"), {
    id: "roomz-room-abcdef", kind: "listing", name: "Fictional Court · Middle room", area: "Bukit Jalil",
    type: "Middle room", price: 1250, lat: 3.0581, lng: 101.6912, source: { name: "Roomz", url: roomUrl },
    locationPrecision: "publisher", priceBasis: "Advertised monthly rent", photos: [photo], photoScope: "listing",
  });
  const unit = parseListing(listing({ kind: "property", headline: "Fictional  condo\nunit", poi: "" }), unitUrl, "ghijkl");
  assert.equal(unit?.name, "Fictional condo unit");
  assert.equal(unit?.type, "Whole unit");
  assert.equal(parseListing(listing({ land: "For Commercial" }), roomUrl, "abcdef"), null);
  assert.equal(parseListing(listing({ lat: "5.4100" }), roomUrl, "abcdef"), null);
  assert.throws(() => parseListing(listing({ price: "Contact owner" }), roomUrl, "abcdef"), /monthly rent/);
});

test("keeps the last successful Roomz file when a page breaks and expires it after 72 hours", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "staykl-roomz-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "roomz.json");
  const pages = new Map([
    [searchUrl("room", location, 1), search([roomUrl])],
    [searchUrl("room", location, 2), search([roomUrl])],
    [searchUrl("property", location, 1), search([unitUrl], "property")],
    [searchUrl("property", location, 2), search([], "property")],
    [roomUrl, listing()],
    [unitUrl, listing({ kind: "property", poi: "" })],
  ]);
  const requested: string[] = [];
  const fetchPage = async (url: string) => {
    requested.push(url);
    const html = pages.get(url);
    if (html === undefined) throw Error("unexpected request " + url);
    return html;
  };
  const snapshot = await refreshRoomz(file, fetchPage);
  assert.deepEqual(snapshot.homes.map((home) => home.id), ["roomz-room-abcdef", "roomz-property-ghijkl"]);
  assert.equal(requested.filter((url) => url === roomUrl).length, 1);
  validateRentalSources(snapshot, "listing");
  for (const changes of [
    { source: { name: "Roomz", url: roomUrl + "?ref=1" } }, { id: "roomz-abcdef" },
    { locationPrecision: "development" }, { photos: ["https://example.com/photo.jpg"] },
  ]) assert.throws(() => validateRentalSources({ ...snapshot, homes: [{ ...snapshot.homes[0], ...changes }] }, "listing"));

  const previous = await readFile(file, "utf8");
  await assert.rejects(refreshRoomz(file, async (url) => {
    if (url === unitUrl) return "<h1>Layout changed</h1>";
    return fetchPage(url);
  }), /Missing Roomz headline, monthly rent or map pin/);
  assert.equal(await readFile(file, "utf8"), previous);

  const checked = new Date(snapshot.checkedAt);
  const fresh = await readLocalNotices(dir, checked);
  assert.deepEqual(fresh.homes.map((home) => home.id), ["roomz-room-abcdef", "roomz-property-ghijkl"]);
  const expired = await readLocalNotices(dir, new Date(checked.valueOf() + 72 * 3600_000));
  assert.equal(expired.homes.length, 0);
  assert.equal(expired.sources.find((source) => source.name === "Roomz")?.status, "stale");
});
