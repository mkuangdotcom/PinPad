# Public rental atlas

The account-free desktop atlas is a separate Next.js static export. It opens to a 2D Kuala Lumpur transit map with 16 fictional homes. Its listing fixture was frozen on **9 December 2026 (MYT)**. The root Next app serves the private listing and outreach workspace.

## Local review

From the repository root with Node 22 and dependencies installed:

```sh
npm run atlas:build
npm run atlas:preview
```

Open the [atlas](http://127.0.0.1:4181/), [Kajang example](http://127.0.0.1:4181/?line=KGL), or [keyboard destination picker](http://127.0.0.1:4181/?search=1). For hot reload run `npm run atlas:dev` on the same port, or set `STAYKL_ATLAS_PORT`. Both preview commands bind to loopback and handle the same Google Maps short-link endpoint. Ordinary searches, explicit pin links, map tiles and journeys use local data. Shortened Maps links need an internet connection.

The Kajang example shows five homes within a 15-minute station walk and a 30-minute estimated trip to the Petronas Twin Towers in the bundled snapshot. Click Bayu Apartment and open **View trip** to compare its walk to a Kajang station with the fastest journey to the destination. Test different budgets in **Filters**. Covered Walks displays illustrative KLCC segments. The 3D switch uses available central KL and Sunway building footprints.

The Bukit Bintang MRT pilot uses mapped public entrances for Bayu Apartment, Kiara Rooms and Balau Flat. **Show station walk** ends at the named door. Seri Mansard uses the station-centre estimate because the pin has no verified connection to the routed street. The Kajang filter uses these walks at full precision, even when the fastest commute takes another line or goes directly on foot.

Drag **Travel time limit** to reveal the area within your budget. The light green shade marks 15 minutes or less, amber marks 40, red marks 65 and deep red marks 90. Between those times the colour changes gradually. The colours stay fixed as the limit changes. Click **Travel-time colours** to hide or show the shading. Line and rent filters narrow the homes, while the shading always shows the journey to your chosen destination.

Choose **Morning timetable** to compare KLCC, KL Sentral and Bandar Utama. Set a departure minute or use the full 07:30–08:00 window. Homes qualify on their median door-to-door time in seconds. Select a home to see how many timetables fit and open its example trip. At KLCC with a 30-minute limit, Kapas Suite first appears when moving from 07:49 to 07:50. For an arbitrary pin use **Quick estimate**. New or relocated rentals can use quick estimates immediately. Run `npm run atlas:morning` to calculate morning times and example trips for their current coordinates. [Try KLCC at 07:50](http://127.0.0.1:4181/?morning=klcc&departure=07:50)

The [morning commute comparison](http://127.0.0.1:4181/morning) covers 07:30–08:00 for three workplaces using the same dated sample. Change the departure minute and budget to compare the atlas estimate with the timetable. [Pilot method, sources and replay](../docs/morning-pilot/README.md)

## Rebuild the transit network

Pick a Malaysia service date covered by all three downloads. From the repository root:

```sh
npm run atlas:rebuild-network -- --service-date 2026-12-09
```

The command downloads the current Prasarana rail/BRT, MRT feeder and Rapid KL city-bus GTFS ZIPs. It applies the service calendars and date exceptions, then writes `public/assets/network.json` under `atlas/`. The JSON records the service date in `Asia/Kuala_Lumpur`, each source URL and the SHA-256 of each ZIP. The bundled network was built for 9 December 2026 (MYT). Live downloads can change and may stop covering that date. [Malaysia’s official GTFS catalogue](https://developer.data.gov.my/realtime-api/gtfs-static)

The command prints the archive directory under the ignored `.data/atlas-gtfs/` folder. Keep those ZIPs to repeat the build offline. Pass that directory with `--feed-dir` and use `--out` to write a comparison file:

```sh
npm run atlas:rebuild-network -- --service-date 2026-12-09 \
  --feed-dir "$ATLAS_GTFS_DIR" --out /tmp/staykl-network.json
cmp atlas/public/assets/network.json /tmp/staykl-network.json
```

Set `ATLAS_GTFS_DIR` to the printed directory, or to any directory containing the three original files named `rapid-rail-kl.zip`, `rapid-bus-mrtfeeder.zip` and `rapid-bus-kl.zip`. The same ZIP bytes and service date produce identical JSON. Run `npm run atlas:build` and `npm run atlas:test` after refreshing the network. Review cached walks if stops move or bus patterns change.

## Rebuild the Bukit Bintang entrance walks

From the repository root, run `npm run atlas:rebuild-entrances`. The command reads the archived foot routes and entrance evidence in `data/station-entrances/` and writes `public/assets/entrance-walks.json` under `atlas/`. Pass `-- --out /tmp/staykl-entrance-walks.json` to compare a replay with the committed asset. The rebuild is offline and uses only public data. [Source evidence and route decisions](data/station-entrances/README.md)

## Data and estimates

- `data/homes.json` is the version 1 public listing contract. The build verifies its field allowlist in `lib/snapshot.ts`. Make changes to the public fixture deliberately. The public build has no database credentials or dependency on the scraper, tracker or private API.
- `network.json` contains display lines, shapes and a routing graph. The rail feed supplies Sunway BRT. A `forward` edge records a bus pattern's scheduled stop order. The destination-based search traverses that edge backwards to find trips from homes to the pin. Rail `ride` edges are bidirectional.
- The public app calls the shared `lib/railGraph.ts` engine once per confirmed destination. Rent, line and duration changes filter those results in memory. Home access walks are cached across pin changes. Each bus pattern within walking range is considered, including services sharing a stop. The trip sheet marks routed walks and estimates. Transit geometry is matched against both stops of each ride segment. A dashed segment indicates an approximate connection. The line filter measures a separate home-to-stop walk. Its line can differ from the fastest trip's boarding line. Journeys use representative patterns and estimated waits for the recorded service date.
- `access.json` and `line-access.json` contain precomputed walks to stop coordinates, using path distance at 4.6 km/h. The atlas can reuse the walks when a refresh reindexes trips at the same stop. It compares those walks with distance estimates for uncached stops. If a home moves, regenerate its access data before reusing the fixture. The local place index and basemap have regional coverage with more detailed tiles around central KL and Sunway. [Map and transit credits](public/credits.html)
- The entrance pilot replaces access to KG18A for each covered pin. If a pilot pin moves, the atlas recalculates distance estimates for it until its walks are refreshed. Entrance minutes use 4.6 km/h and measure the exterior route to the door. Signal delays and the walk from the door to the platform are outside that measurement.

## Verification and hosting

`npm run atlas:test` exercises the shared router and walks through the built export in Chromium, including private-path exclusions. Run `npx playwright install chromium` if the browser is missing. The [design proposal](https://github.com/mkuangdotcom/StayKL/pull/3) describes the first scope and routing comparison.

The deployable directory is `atlas/out`. The Cloudflare configuration in `atlas/wrangler.jsonc` serves these Static Assets and invokes the Worker for `/resolve`. It can be checked locally with `npx wrangler@4 dev --local --config atlas/wrangler.jsonc` after building. Production release and the private site's hosting are separate maintainer decisions.
