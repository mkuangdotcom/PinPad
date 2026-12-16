import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readLocalNotices } from "../../atlas/lib/local-notices.mjs";
import { validateRentalSources } from "../../atlas/lib/rental-sources.mjs";
import { parseListing, parseSearchPage, refreshRoomz, searchUrl } from "../rental-sources/roomz.mjs";

const near = { name: "Bukit Jalil, WP Kuala Lumpur", lat: 3.058, lng: 101.678, radiusKm: 3 };
const location = near.name;
const roomUrl = "https://roomz.asia/my/rent/room/abcdef/fictional-middle-room-near-lrt";
const unitUrl = "https://roomz.asia/my/rent/property/ghijkl/fictional-condo-unit";
const photo = "https://roomz-my-production.oss-ap-southeast-3.aliyuncs.com/room_photos/1/2/Fictional-metaZm9v%3D--preview.jpg"
  + "?Expires=1799856000&OSSAccessKeyId=TESTKEY1&Signature=abc%2Fdef%3D";

function feature(label: string, value: string) {
  return `<!-- ${label} -->\n<div class="flex"><i class="fa-bed"></i><span class="font-medium">${value}</span></div>`;
}

function listing({ kind = "room", headline = "Fictional middle room near LRT", price = "RM&nbsp;1,250.00", lat = "3.0581",
  lng = "101.6912", land = "For Residential", roomType = "Middle Room", poi = "Fictional Court" } = {}) {
  const poiData = poi ? `poiData: { id: 1, name: '${poi.replace("'", "\\'")}', address: 'Fictional Court, Bukit Jalil' }` : "";
  return `<h1>${headline}</h1>
    <div class="text-2xl">${price}<span class="font-normal">/&nbsp;month</span></div>
    <a href="${photo.replaceAll("&", "&amp;")}" data-fancybox="${kind}-gallery"></a>
    <a href="${photo.replaceAll("&", "&amp;")}" data-fancybox="${kind}-gallery"></a>
    <a href="https://example.com/photo.jpg" data-fancybox="${kind}-gallery"></a>
    ${feature("Building Type", "Condominium")}${feature("Land Title", land)}${kind === "room" ? feature("Room Type", roomType) : ""}
    <script>
      const latitude = ${lat};
      const longitude = ${lng};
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
  assert.deepEqual(parseListing(listing(), roomUrl, "abcdef", near), {
    id: "roomz-room-abcdef", kind: "listing", name: "Fictional Court · Middle room", area: "Bukit Jalil",
    type: "Middle room", price: 1250, lat: 3.0581, lng: 101.6912, source: { name: "Roomz", url: roomUrl },
    locationPrecision: "publisher", priceBasis: "Advertised monthly rent", photos: [photo], photoScope: "listing",
  });
  const unit = parseListing(listing({ kind: "property", headline: "Fictional  condo\nunit", poi: "" }), unitUrl, "ghijkl", near);
  assert.ok(unit && unit !== "unverified");
  assert.equal(unit.name, "Fictional condo unit");
  assert.equal(unit.type, "Whole unit");
  assert.equal(parseListing(listing({ land: "For Commercial" }), roomUrl, "abcdef", near), null);
  assert.equal(parseListing(listing({ lat: "5.4100" }), roomUrl, "abcdef", near), null);
  assert.throws(() => parseListing(listing({ price: "Contact owner" }), roomUrl, "abcdef", near), /monthly rent/);
});

test("decodes escaped building names in the inline map script without failing the refresh", () => {
  for (const [written, expected] of [
    ["Fictional\\x27s Court", "Fictional's Court"], ["Fictional\\u2013Court", "Fictional–Court"],
    ["Fictional\tCourt\\0", "Fictional Court"], ['Fictional \\"Court\\"', 'Fictional "Court"'],
  ]) {
    const html = listing().replace("name: 'Fictional Court'", `name: '${written}'`);
    const home = parseListing(html, roomUrl, "abcdef", near);
    assert.ok(home && home !== "unverified");
    assert.equal(home.name, `${expected} · Middle room`);
  }
});

test("skips an ad without a linked building when its pin is far from the searched area", () => {
  const cityCentre = { lat: "3.1390", lng: "101.6869" };
  assert.equal(parseListing(listing({ ...cityCentre, poi: "" }), roomUrl, "abcdef", near), "unverified");
  const linked = parseListing(listing(cityCentre), roomUrl, "abcdef", near);
  assert.ok(linked && linked !== "unverified");
  assert.equal(linked.lat, 3.139);
  const sentral = { name: "KL Sentral, WP Kuala Lumpur", lat: 3.1344, lng: 101.6863, radiusKm: 2.5 };
  assert.equal(parseListing(listing({ ...cityCentre, poi: "" }), roomUrl, "abcdef", sentral), "unverified");
  const nearby = parseListing(listing({ lat: "3.1300", lng: "101.6850", poi: "" }), roomUrl, "abcdef", sentral);
  assert.ok(nearby && nearby !== "unverified");
});

test("keeps the last successful Roomz file when a page breaks and expires it after 72 hours", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pinpad-roomz-"));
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
  const { snapshot, unverified, reused, areas } = await refreshRoomz(file, fetchPage, [near]);
  assert.deepEqual(snapshot.homes.map((home) => home.id), ["roomz-room-abcdef", "roomz-property-ghijkl"]);
  assert.equal(unverified, 0);
  assert.equal(reused, 0);
  assert.deepEqual(areas, [{ name: near.name, listed: 2, unverified: 0 }]);
  assert.equal(requested.filter((url) => url === roomUrl).length, 1);
  validateRentalSources(snapshot, "listing");
  for (const changes of [
    { source: { name: "Roomz", url: roomUrl + "?ref=1" } }, { id: "roomz-abcdef" },
    { id: "roomz-property-abcdef" }, { id: "roomz-room-zzzzzz" },
    { locationPrecision: "development" }, { photos: ["https://example.com/photo.jpg"] },
  ]) assert.throws(() => validateRentalSources({ ...snapshot, homes: [{ ...snapshot.homes[0], ...changes }] }, "listing"));

  requested.length = 0;
  const again = await refreshRoomz(file, fetchPage, [near]);
  assert.equal(again.reused, 2);
  assert.deepEqual(again.snapshot.homes, snapshot.homes);
  assert.deepEqual(requested.filter((url) => !url.includes("/search?")), []);

  const previous = await readFile(file, "utf8");
  await assert.rejects(refreshRoomz(file, async (url) => {
    if (url === searchUrl("property", location, 1)) return "<main>Please verify you are human</main>";
    return fetchPage(url);
  }, [near]), /Unrecognised Roomz search page/);
  assert.equal(await readFile(file, "utf8"), previous);
  const stale = JSON.parse(previous);
  stale.checkedAt = new Date(Date.now() - 21 * 3600_000).toISOString();
  await writeFile(file, JSON.stringify(stale));
  await assert.rejects(refreshRoomz(file, async (url) => {
    if (url === unitUrl) return "<h1>Layout changed</h1>";
    return fetchPage(url);
  }, [near]), /Missing Roomz headline, monthly rent or map pin/);

  await writeFile(file, previous);
  const checked = new Date(again.snapshot.checkedAt);
  const fresh = await readLocalNotices(dir, checked);
  assert.deepEqual(fresh.homes.map((home) => home.id), ["roomz-room-abcdef", "roomz-property-ghijkl"]);
  const expired = await readLocalNotices(dir, new Date(checked.valueOf() + 72 * 3600_000));
  assert.equal(expired.homes.length, 0);
  assert.equal(expired.sources.find((source) => source.name === "Roomz")?.status, "stale");
});

test("lets a later area keep an unlinked ad that an earlier area rejected, without fetching it again", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pinpad-roomz-areas-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "roomz.json");
  const cheras = { name: "Cheras, WP Kuala Lumpur", lat: 3.1045, lng: 101.7322, radiusKm: 5 };
  const pages = new Map([
    [searchUrl("room", near.name, 1), search([roomUrl])],
    [searchUrl("property", near.name, 1), search([], "property")],
    [searchUrl("room", cheras.name, 1), search([roomUrl])],
    [searchUrl("property", cheras.name, 1), search([], "property")],
    [roomUrl, listing({ lat: "3.0880", lng: "101.7100", poi: "" })],
  ]);
  const requested: string[] = [];
  const { snapshot, unverified, areas } = await refreshRoomz(file, async (url) => {
    requested.push(url);
    const html = pages.get(url);
    if (html === undefined) throw Error("unexpected request " + url);
    return html;
  }, [near, cheras], 1);
  assert.deepEqual(snapshot.homes.map((home) => home.id), ["roomz-room-abcdef"]);
  assert.equal(unverified, 0);
  assert.equal(requested.filter((url) => url === roomUrl).length, 1);
  assert.deepEqual(areas.map((area) => area.unverified), [1, 0]);

  const future = { ...snapshot, checkedAt: new Date(Date.now() + 3600_000).toISOString() };
  await writeFile(file, JSON.stringify(future));
  requested.length = 0;
  const again = await refreshRoomz(file, async (url) => {
    requested.push(url);
    return pages.get(url) ?? "";
  }, [near, cheras], 1);
  assert.equal(again.reused, 0);
  assert.equal(requested.filter((url) => url === roomUrl).length, 1);
});
