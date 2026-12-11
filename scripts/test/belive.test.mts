import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parseBuilding, refreshBeLive } from "../rental-sources/belive.mjs";

const path = "/our-rooms/fictional/test-residence";
const url = `https://www.belive.asia${path}`;
const offerPath = "/booking-v2/test-residence-for-rent-Zk9v";

function room(name: string, status: string, action: string, rent = "RM 1,080.50") {
  return `<div><div><h3>${name}</h3></div>
    <div><p><span>${status}</span><span><span>from</span><span>${rent}</span><span>/ month</span></span></p>
    <div>${action}</div></div></div>`;
}

function page(rooms: string, addressLocality = "Fictional District") {
  return `<script type="application/ld+json">${JSON.stringify({
    "@type": "ApartmentComplex", name: "Test Residence", url,
    address: { addressLocality, addressCountry: "MY" },
    geo: { latitude: "3.17001", longitude: "101.73001" },
  })}</script>
  <section id="rooms"><div><h2>Rooms in this condo</h2><p>Prices are per month and include charges.</p></div>${rooms}</section>`;
}

const direct = `<a aria-label="Book now" href="${offerPath}"></a>`;
const available = room("Studio", "Available now", direct);
const pickerWords = "Single Bed room with Common Bathroom";
const pickerCard = room("Single Bed", "Available now", `<button aria-label="Book now: choose a ${pickerWords}"></button>`);

function pickerScripts(choices: { href: string; price: string; status: string; gender?: string }[], condo = "test-residence") {
  const row = `25:${JSON.stringify(["$", "div", null, { children: ["$", "$L12", null, { condo, roomWords: pickerWords, choices }] }])}\n`;
  return [row.slice(0, 45), row.slice(45)].map((chunk) =>
    `<script>self.__next_f.push(${JSON.stringify([1, chunk])})</script>`).join("");
}

test("imports advertised available rooms with building precision and their original URL", () => {
  const rooms = available
    + room("Fictional Balcony Room", "Unavailable", direct)
    + room("Fictional Single Room", "Free from 20 Dec", direct)
    + room("Fictional Double Room", "Available now", '<button aria-label="Book now"></button>');

  const [home, extra] = parseBuilding(page(rooms), url);
  assert.equal(extra, undefined);
  assert.match(home.id, /^belive-[a-f0-9]{24}$/);
  const { id, ...fields } = home;
  assert.equal(id, parseBuilding(page(available), url)[0].id);
  assert.notEqual(id, parseBuilding(page(available.replace("Zk9v", "zk9v")), url)[0].id);
  assert.deepEqual(fields, {
    kind: "listing", name: "Test Residence · Studio", area: "Fictional District", type: "Studio",
    price: 1080.5, lng: 101.73001, lat: 3.17001,
    source: { name: "BeLive", url: `https://www.belive.asia${offerPath}` },
    priceBasis: "Advertised starting monthly price, including charges. Rent varies with the tenancy term.",
    locationPrecision: "development",
  });
});

test("keeps only photos from the matching room card and labels the property fallback", () => {
  const cdn = "https://d22mswjtbctm8c.cloudfront.net/Malaysia/production/";
  const gallery = '<img src="/_next/image?url=' + encodeURIComponent(cdn + "general/room-a.jpg") + '&amp;w=640&amp;q=75">';
  const other = room("Second room", "Available now", direct.replace(offerPath, offerPath + "B"));
  const html = page(available.replace("<h3>", gallery + '<img src="https://example.com/logo.jpg"><h3>') + other)
    .replace('"@type":', '"image":["' + cdn + 'property/building.jpg"],"@type":');
  const [first, second] = parseBuilding(html, url);
  assert.deepEqual([first.photoScope, first.photos], ["room-type", [cdn + "general/room-a.jpg"]]);
  assert.deepEqual([second.photoScope, second.photos], ["building", [cdn + "property/building.jpg"]]);
});

test("rejects unknown monthly rent, link, status and incomplete building markup", () => {
  assert.throws(() => parseBuilding(page(available.replace("1,080.50", "1,08.50")), url), /monthly rent/);
  assert.throws(() => parseBuilding(page(available.replace(offerPath, `https://example.org${offerPath}`)), url), /direct BeLive offer/);
  assert.throws(() => parseBuilding(page(available.replace("Available now", "Something changed")), url), /availability/);
  assert.throws(() => parseBuilding(page(available, ""), url), /building data/);
  assert.throws(() => parseBuilding(page(""), url), /room cards/);
});

test("reads public room picker options with their own availability and advertised price", () => {
  const html = page(pickerCard) + pickerScripts([
    { href: `${offerPath}?check_in=2026-12-20`, price: "RM 780", status: "Free from 20 Dec" },
    { href: `${offerPath}A`, price: "RM 880", status: "Available now", gender: "female" },
    { href: `${offerPath}B`, price: "RM 980", status: "Available now" },
  ]);
  const homes = parseBuilding(html, url);
  assert.deepEqual(homes.map(({ name, price, source }) => ({ name, price, href: source.url })), [
    { name: "Test Residence · Single Bed (female-only unit)", price: 880, href: `https://www.belive.asia${offerPath}A` },
    { name: "Test Residence · Single Bed", price: 980, href: `https://www.belive.asia${offerPath}B` },
  ]);
  const wrongBuilding = page(pickerCard) + pickerScripts([
    { href: `${offerPath}A`, price: "RM 880", status: "Available now" },
  ], "unrelated-residence");
  assert.throws(() => parseBuilding(wrongBuilding, url), /Missing available BeLive room picker choices/);
});

test("updates snapshots atomically and preserves a prior snapshot on an incomplete refresh", async () => {
  const directory = await mkdtemp(join(tmpdir(), "staykl-belive-"));
  const output = join(directory, "belive.json");
  try {
    const initial = await refreshBeLive(output, async () => page(available), [path]);
    assert.equal(initial.schemaVersion, 1);
    assert.equal(initial.homes.length, 1);
    assert.ok(Number.isFinite(Date.parse(initial.checkedAt)));
    const previous = await readFile(output, "utf8");

    await assert.rejects(refreshBeLive(output, async (requested) => {
      if (requested === url) return page(available);
      throw new Error("HTTP 403");
    }, [path, "/our-rooms/fictional/other-residence"]), /HTTP 403/);
    await assert.rejects(refreshBeLive(output, async () => page(available).replace("3.17001", "5.17001"),
      [path]), /Invalid rental source record/);
    await assert.rejects(refreshBeLive(output, async () => page(available + available.replace("1,080.50", "980")),
      [path]), /Conflicting BeLive offer/);
    assert.equal(await readFile(output, "utf8"), previous);
    assert.deepEqual(await readdir(directory), ["belive.json"]);

    await refreshBeLive(output, async () => page(room("Studio", "Unavailable", direct)), [path]);
    assert.deepEqual(JSON.parse(await readFile(output, "utf8")).homes, []);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
