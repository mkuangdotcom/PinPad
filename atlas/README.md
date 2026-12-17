# Pinpad

The account-free desktop atlas is a separate Next.js static export. It opens to a 2D Kuala Lumpur transit map with the committed **Rental listings** snapshot, last scraped **17 December 2026, 1:00 PM (MYT)**. **Housing programmes** shows four DBKL public housing developments, checked **12 December 2026 (MYT)**, with programme locations and rents but no vacancy information. The **Sample rentals** view retains 16 fictional homes from **9 December 2026 (MYT)**. The root Next app serves the private listing and outreach workspace.

## Start from a fresh clone

With Node.js 22 or newer, run `npm run demo` from the repository folder and open the URL printed in the terminal. The command installs dependencies and the Playwright Chromium headless shell, fetches live listings and builds the local atlas. The first run needs internet access. A later source failure is reported in the map, alongside any still-current offers. Set `PINPAD_ATLAS_PORT` if you need a fixed port.

On a fresh Linux machine, Chromium may need system libraries to open SpeedHome. If Playwright reports missing libraries, run `npx playwright install-deps chromium` from the repository after the first setup, then rerun `npm run demo`. [Playwright Linux setup](https://playwright.dev/docs/browsers#install-system-dependencies)

## Local review

From the repository root with Node 22 and dependencies installed:

```sh
npm run atlas:build
npm run atlas:preview
```

Open the [atlas](http://127.0.0.1:4181/), [Kajang example](http://127.0.0.1:4181/?dataset=sample&line=KGL), or [keyboard destination picker](http://127.0.0.1:4181/?search=1). For hot reload run `npm run atlas:dev` on the same port, or set `PINPAD_ATLAS_PORT`. Both preview commands bind to loopback and handle the same Google Maps short-link endpoint. Ordinary searches, explicit pin links, map tiles and journeys use local data. Shortened Maps links need an internet connection.

The sample Kajang example shows five homes within a 15-minute station walk and a 30-minute estimated trip to the Petronas Twin Towers in the bundled snapshot. Select Bayu Apartment in the sidebar to open its trip sheet and compare its walk to a Kajang station with the fastest journey to the destination. Choose **Browse rentals** to return to the list. Test different budgets in **Filters**. Walk to station draws the route from a rental to its nearest station. The 3D switch uses available central KL and Sunway building footprints.

Open Jati Courtyard and swipe its photos or select a dot below them.

The Bukit Bintang MRT pilot uses mapped public entrances for Bayu Apartment, Kiara Rooms and Balau Flat. **Show station walk** ends at the named door. Seri Mansard uses the station-centre estimate because the pin has no verified connection to the routed street. The Kajang filter uses these walks at full precision, even when the fastest commute takes another line or goes directly on foot.

Drag **Commute time** between 15 and 90 minutes to filter rental pins and the list. **Commute area** shades the places you can reach and has its own **Area within** slider, so the shading and the rental filter can differ. Green marks short journeys, through yellow to red as journeys get longer. Each place keeps its colour when you move the slider. Turn **Commute area** off to hide the shading. Links can set both with `limit` and `area`. A link with only `limit` starts the area at the same value. A link with only `area` leaves the rental filter at its default. [Try First Avenue with a 30-minute filter and a 60-minute area](http://127.0.0.1:4181/?place=bandar-utama&limit=30&area=60)

Selecting a pin opens a preview with the rent, total commute and the estimated walk to the nearest station, matching the list. **View trip** opens the full journey.

## Listing snapshot

`atlas/data/listings-snapshot.json` is generated. Run `npm run rentals:snapshot` after a refresh instead of editing it. The command validates each local source file, keeps publisher photos, removes phone-like text from names, and keeps each listing's facts and original link. A source with no new successful refresh keeps its earlier records and scrape date. The static build bundles the file, shows **Last scraped** in the sidebar and per-source dates in **Map data**, and drops council notices after their closing day. The listings don't expire with the 72-hour local rule, so check the original ad for availability.

## Current rental notices

The local atlas reads SpeedHome, Roomz, BeLive, MPSepang, Mudah and iBilik without an account or database. Use `npm run demo` from a fresh clone. For the individual steps after installing npm dependencies, run the following commands.

```sh
npx playwright install --only-shell chromium
npm run rentals:refresh
npm run atlas:build
npm run atlas:local-rentals
```

Open the [local rental atlas](http://127.0.0.1:4181/?dataset=local), which shows this refresh as **Local refresh**, and choose **Browse all** to see rooms beyond your commute limit. BeLive shows its advertised starting price per month. Each room links to its original offer. The local preview drops BeLive, SpeedHome, Roomz, Mudah and iBilik offers 72 hours after the last successful refresh. [BeLive near KLCC](https://www.belive.asia/our-rooms/near/near-klcc)

SpeedHome checks up to two pages each in Kuala Lumpur and Petaling Jaya. The importer matches ads to the original detail links on the directory cards, counts each source ID once, and uses the publisher’s map pin for the commute. Future move-in dates appear in the details. Open **Map data** to see the count and time for each publisher. Run `npm run rentals:speedhome` for this source alone. [Kuala Lumpur directory](https://speedhome.com/rent/kuala-lumpur) · [Petaling Jaya directory](https://speedhome.com/rent/petaling-jaya)

Roomz covers six rail-side areas: Bukit Jalil, Sri Petaling, Cheras, Wangsa Maju, KL Sentral and Petaling Jaya. For each area the reader checks up to two search pages each of rooms and whole properties, then opens each new ad once at the shared request pace for its monthly rent, map pin and photos. Ads it kept in the last 20 hours are reused without opening them again. Car parks and non-residential ads are left out. Ads linked to a named Roomz building keep the publisher's pin. Roomz gives some unlinked ads a fallback pin, such as the Kuala Lumpur city centroid. An unlinked ad is skipped and counted as unverified when its pin falls outside its area's radius (2.5 km around KL Sentral to 6 km around Asia Jaya for Petaling Jaya) or on a known fallback point. The 17 December 2026 (MYT) refresh kept 197 listings and skipped 75 with unverified pins. A first refresh opens about 270 ads and takes around ten minutes. Run `npm run rentals:roomz` for this source alone. [Locations](https://roomz.asia/my/locations)

The December 2026 Sepang batch lists individual apartments in one development. Its monthly minimum bids, application deadlines in Malaysia time, and building-level pins are labelled. Read the original notice for eligibility and availability. Expired notices drop out after the closing day. A failed fetch preserves the last successful check, whose date stays visible. The local atlas reports unavailable sources even when the other publisher succeeds. [MPSepang residential and commercial notices](https://epharta.mpsepang.gov.my/home/advertisement_premis)

The local viewer reads only the selected public facts in `.data/rental-sources/{belive,sepang,speedhome,roomz,mudah,ibilik}.json`. The official notice is one page per batch, so each outbound link points to the unit text on that page. Only mapped residential developments enter the viewer. The local viewer loads listing photos from SpeedHome, Roomz, Mudah and iBilik, BeLive room photos and council notice images. A property photo is labelled when a room has no published photo. Contact details and application records are excluded. Mudah pins and iBilik ads without an address are neighbourhood-level, so the map skips a station walk. The public static export contains the DBKL programme catalogue and the listing snapshot, with publisher photos and links to the original providers. Contact details stay out. [DBKL inventory, scheme rates and map pin evidence](../docs/data/dbkl-housing.md)

In **Actions → Scrape listings → Run workflow**, choose **rental_sources**. Independent jobs check SpeedHome, Roomz, BeLive, MPSepang, Mudah, iBilik and DBKL. The run summary reports the count and check time for each. The DBKL artifact contains the licensed catalogue. If the government archive temporarily cannot be reached, the run marks this artifact `cached` and preserves its original check date. A changed or unreadable workbook fails validation. On a private repository the run also saves the listing preview JSON files for three days. Download them into `.data/rental-sources/`, or run the local refresh to read the offers directly. To update the public catalogue, review the DBKL artifact and update the snapshot and cutoff date together in a PR. [GitHub workflow](../.github/workflows/scrape.yml)

### What the public pages contain

On 12 December 2026 (MYT) we checked the pages returned to an ordinary visitor. The importers keep the price, availability, original URL and map location when the publisher identifies them.

| Publisher | What we observed | Atlas use |
| --- | --- | --- |
| BeLive | Building coordinates in structured JSON. Room cards show availability and a monthly starting price. Some cards open a room chooser. | Available offers with a verified original room link. [Page evidence and supported buildings](../docs/data/belive.md) |
| MPSepang | A table of 12 properties. Three entries specified residential use, a distinct unit, a minimum monthly bid and a common application deadline. | The local viewer links to each unit in the shared official notice. [Original notice](https://epharta.mpsepang.gov.my/home/advertisement_premis) |
| DBKL | A downloadable Excel sheet identifies rental-and-sale developments. | Four mapped programmes. Rate and vacancy context are documented separately. [Catalogue evidence](../docs/data/dbkl-housing.md) |
| Mudah | The KL and Selangor directories publish monthly rents, original ad links and neighbourhoods. The private tracker reads the regular rental cards and uses approximate area pins. | Maintainer-approved local reader. Neighbourhood pins, no station walk. Contacts stay out. [Directory](https://www.mudah.my/kuala-lumpur/rooms-for-rent) · [Publisher terms](https://www.mudah.my/about/terms-of-service/) |
| iBilik | The KL directory returned HTTP 200 with 16 distinct room-ad links in the HTML response. | Maintainer-approved local reader. Area pin unless the ad has an address. Contacts stay out. [Directory](https://www.ibilik.com/locations/malaysia/kuala-lumpur/room-rentals) · [Publisher terms](https://www.ibilik.com/term) |
| SPEEDHOME | The browser directory supplies advertised rent, coordinates, move-in dates, and links to individual ads. | The local preview uses the publisher’s coordinates and links for ads inside the atlas area. [Directory](https://speedhome.com/rent/kuala-lumpur) |
| Roomz | Search pages returned HTTP 200 with 20 room links per page. Ad pages carry monthly rent, a map pin and signed photo links. Its terms of use prohibit automated access and copying without written consent. | Maintainer-approved local reader for six rail-side areas, run on demand at the shared request pace. Records stay in the ignored local store and link to the original ad. [Directory](https://roomz.asia/my/location/bukit-jalil) · [Publisher terms](https://roomz.asia/my/legal/terms_of_use) |

## Rebuild the transit network

Pick a Malaysia service date covered by all three downloads. From the repository root:

```sh
npm run atlas:rebuild-network -- --service-date 2026-12-09
```

The command downloads the current Prasarana rail/BRT, MRT feeder and Rapid KL city-bus GTFS ZIPs. It applies the service calendars and date exceptions, then writes `public/assets/network.json` under `atlas/`. The JSON records the service date in `Asia/Kuala_Lumpur`, each source URL and the SHA-256 of each ZIP. The bundled network was built for 9 December 2026 (MYT). Live downloads can change and may stop covering that date. [Malaysia’s official GTFS catalogue](https://developer.data.gov.my/realtime-api/gtfs-static)

The command prints the archive directory under the ignored `.data/atlas-gtfs/` folder. Keep those ZIPs to repeat the build offline. Pass that directory with `--feed-dir` and use `--out` to write a comparison file:

```sh
npm run atlas:rebuild-network -- --service-date 2026-12-09 \
  --feed-dir "$ATLAS_GTFS_DIR" --out /tmp/pinpad-network.json
cmp atlas/public/assets/network.json /tmp/pinpad-network.json
```

Set `ATLAS_GTFS_DIR` to the printed directory, or to any directory containing the three original files named `rapid-rail-kl.zip`, `rapid-bus-mrtfeeder.zip` and `rapid-bus-kl.zip`. The same ZIP bytes and service date produce identical JSON. Run `npm run atlas:build` and `npm run atlas:test` after refreshing the network. Review cached walks if stops move or bus patterns change.

## Rebuild the Bukit Bintang entrance walks

From the repository root, run `npm run atlas:rebuild-entrances`. The command reads the archived foot routes and entrance evidence in `data/station-entrances/` and writes `public/assets/entrance-walks.json` under `atlas/`. Pass `-- --out /tmp/pinpad-entrance-walks.json` to compare a replay with the committed asset. The rebuild is offline and uses only public data. [Source evidence and route decisions](data/station-entrances/README.md)

## Data and estimates

- `data/homes.json` is the version 1 sample listing contract. The build verifies its field allowlist in `lib/snapshot.ts`. The `photo` field sets the cover image. An optional `photos` array adds bundled room images to the gallery. The public build has no database credentials or dependency on the scraper, tracker or private API.
- `network.json` contains display lines, shapes and a routing graph. The rail feed supplies Sunway BRT. A `forward` edge records a bus pattern's scheduled stop order. The destination-based search traverses that edge backwards to find trips from homes to the pin. Rail `ride` edges are bidirectional.
- The public app calls the shared `lib/railGraph.ts` engine once per confirmed destination. Rent, line and duration changes filter those results in memory. Home access walks are cached across pin changes. Each bus pattern within walking range is considered, including services sharing a stop. The trip sheet marks routed walks and estimates. Transit geometry is matched against both stops of each ride segment. A dashed segment indicates an approximate connection. The line filter measures a separate home-to-stop walk. Its line can differ from the fastest trip's boarding line. Journeys use representative patterns and estimated waits for the recorded service date.
- `access.json` and `line-access.json` contain precomputed walks to stop coordinates, using path distance at 4.6 km/h. The atlas can reuse the walks when a refresh reindexes trips at the same stop. It compares those walks with distance estimates for uncached stops. If a home moves, regenerate its access data before reusing the fixture. The local place index and basemap have regional coverage with more detailed tiles around central KL and Sunway. [Map and transit credits](public/credits.html)
- The entrance pilot replaces access to KG18A for each covered pin. If a pilot pin moves, the atlas recalculates distance estimates for it until its walks are refreshed. Entrance minutes use 4.6 km/h and measure the exterior route to the door. Signal delays and the walk from the door to the platform are outside that measurement.

## Verification and hosting

`npm run atlas:test` exercises the shared router and walks through the built export in Chromium, including private-path exclusions. Run `npx playwright install chromium` if the browser is missing. The [design proposal](https://github.com/mkuangdotcom/StayKL/pull/3) describes the first scope and routing comparison.

Production is [https://pinpad-kl.pages.dev](https://pinpad-kl.pages.dev). Deploy `atlas/out` with `npm run atlas:build` then `npm run atlas:deploy`. The private tracker is local: `npm run scrape` and `npm run dev`.
