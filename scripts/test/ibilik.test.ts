import assert from "node:assert/strict";
import test from "node:test";
import { offsetAreaPin, hasAreaOnlyPin } from "../../lib/area-pin";
import { parseIBilikDetail, parseIBilikListingPage } from "../adapters/ibilik";

const sourceId = "019aeae2-0000-7000-8000-000000000001";
const url = `https://www.ibilik.com/room-rentals/${sourceId}/fictional-single-room-in-ttdi`;
const photo = "https://legacy-assets.ibilik.com/production/images/rooms/1/1_1_ori.jpeg";

function adPage({ address = "null", unitCode = "MON", price = 550, roomType = "SINGLE", studio = "!1" } = {}) {
  const product = {
    "@context": "https://schema.org", "@type": ["Product", "Accommodation"], url,
    name: "Fictional single room in TTDI", image: [photo, photo, "https://example.com/other.jpg"],
    address: { "@type": "PostalAddress", addressLocality: "TTDI", addressRegion: "Kuala Lumpur", addressCountry: "MY" },
    geo: { "@type": "GeoCoordinates", latitude: 3.15041, longitude: 101.625 },
    offers: { "@type": "Offer", price, priceSpecification: { "@type": "UnitPriceSpecification", price, priceCurrency: "MYR", unitCode } },
  };
  return `<script type="application/ld+json">${JSON.stringify({ "@type": "Organization", telephone: "+603-00000000" })}</script>
    <script type="application/ld+json">${JSON.stringify(product)}</script>
    <a href="https://wa.me/+60123456789?text=Hello">WhatsApp</a>
    <script>$R[1]={areaId:null,area:null,longitude:101.625,latitude:3.15041,address:${address},viewCount:3,
      ownerProfile:$R[2]={id:"019f-owner",fullName:"Fictional Owner",verifiedAt:null},
      longTermRoomRentalListing:$R[3]={isStudio:${studio},roomType:"${roomType}",bathroomType:"SHARED"}}</script>
    <p>Fully furnished</p>`;
}

test("reads iBilik search links and recognises the empty results page", () => {
  const links = parseIBilikListingPage(`<a href="/room-rentals/${sourceId}/fictional">a</a><a href="/room-rentals/${sourceId}/fictional">b</a>`);
  assert.deepEqual(links, { links: [{ url: `https://www.ibilik.com/room-rentals/${sourceId}/fictional`, sourceId }], itemCount: 1 });
  assert.deepEqual(parseIBilikListingPage("<main><p>No rentals available</p></main>"), { links: [], itemCount: 0 });
  assert.deepEqual(parseIBilikListingPage("<main><span>Filters</span>No rentals available</main>"), { links: [], itemCount: 0 });
  assert.throws(() => parseIBilikListingPage("<main>Please verify you are human</main>"), /no recognizable listing links/);
});

test("marks an ad without an address as an area-level pin and spreads it from the area centre", () => {
  const row = parseIBilikDetail(adPage(), url, sourceId);
  assert.ok(row);
  assert.equal(row.priceRm, 550);
  assert.equal(row.roomType, "small");
  assert.equal(row.area, "TTDI");
  assert.equal(row.pinPrecision, "area");
  assert.ok(hasAreaOnlyPin(row));
  assert.deepEqual({ lat: row.lat, lng: row.lng }, offsetAreaPin({ lat: 3.15041, lng: 101.625 }, sourceId));
  assert.equal(row.address, null);
  assert.match(row.notes ?? "", /TTDI area — the ad gives no address/);
  assert.equal(row.phone, "+60123456789");
  assert.equal(row.contactName, "Fictional Owner");
  assert.equal(row.furnished, "Fully furnished");
  assert.deepEqual(row.photos, [photo]);
});

test("keeps the published pin when the advertiser gives an address", () => {
  const row = parseIBilikDetail(adPage({ address: '"Jalan Fiksyen 1, TTDI"', roomType: "MASTER" }), url, sourceId);
  assert.ok(row);
  assert.equal(row.pinPrecision, null);
  assert.ok(!hasAreaOnlyPin(row));
  assert.deepEqual({ lat: row.lat, lng: row.lng }, { lat: 3.15041, lng: 101.625 });
  assert.equal(row.address, "Jalan Fiksyen 1, TTDI");
  assert.equal(row.notes, null);
  assert.equal(row.roomType, "master");
  assert.equal(parseIBilikDetail(adPage({ studio: "!0" }), url, sourceId)?.roomType, "studio");
});

test("rejects non-monthly rent and pages without the listing data", () => {
  assert.equal(parseIBilikDetail(adPage({ unitCode: "DAY" }), url, sourceId), null);
  assert.equal(parseIBilikDetail(adPage({ price: 0 }), url, sourceId), null);
  assert.equal(parseIBilikDetail("<h1>Fictional room</h1>", url, sourceId), null);
  const unmarked = parseIBilikDetail(adPage().replace(/address:null/, "addr:null"), url, sourceId);
  assert.equal(unmarked?.pinPrecision, "area");
});
