# Public rental atlas

The account-free desktop atlas is a separate Next.js static export. It opens to a 2D Kuala Lumpur transit map with 16 fictional homes. Its listing fixture was frozen on **9 December 2026 (MYT)**. The root Next app serves the private listing and outreach workspace.

## Local review

From the repository root with Node 22 and dependencies installed:

```sh
npm run atlas:build
npm run atlas:preview
```

Open the [atlas](http://127.0.0.1:4181/), [Kajang example](http://127.0.0.1:4181/?line=KGL), or [keyboard destination picker](http://127.0.0.1:4181/?search=1). For hot reload run `npm run atlas:dev` on the same port, or set `STAYKL_ATLAS_PORT`. Both preview commands bind to loopback and handle the same Google Maps short-link endpoint. Ordinary searches, explicit pin links, map tiles and journeys use local data. Shortened Maps links need an internet connection.

The Kajang example shows five homes within a 15-minute station walk and a 30-minute estimated trip to the Petronas Twin Towers. Click Bayu Apartment and open **View trip** to compare its walk to a Kajang station with the fastest journey to the destination. Test different budgets in **Filters**. Covered Walks displays illustrative KLCC segments. The 3D switch uses available central KL and Sunway building footprints.

## Data and estimates

- `data/homes.json` is the version 1 public listing contract. The build verifies its field allowlist in `lib/snapshot.ts`. Make changes to the public fixture deliberately. The public build has no database credentials or dependency on the scraper, tracker or private API.
- The fixed review data under `public/assets` comes from the [saved design](https://github.com/mkuangdotcom/StayKL/pull/3). It combines the July 2026 rail/BRT snapshot with December 2026 representative weekday Rapid KL city and feeder patterns. `network.json` contains display lines, shapes and a graph. A `forward` edge records the permitted ride direction in a bus pattern. The destination-based search traverses that edge backwards to find trips from homes to the pin. Older bidirectional `ride` edges remain supported.
- The public app calls the shared `lib/railGraph.ts` engine once per confirmed destination. Rent, line and duration changes filter those results in memory. Home access walks are cached across pin changes. Each bus pattern within walking range is considered, including services sharing a stop. The trip sheet marks routed walks and estimates. Transit geometry is matched against both stops of each ride segment. A dashed segment indicates an approximate connection. The line filter measures a separate home-to-stop walk. Its line can differ from the fastest trip's boarding line. These are representative weekday estimates. Date-specific timetables and observed punctuality require a later routing pilot.
- `access.json` and `line-access.json` contain precomputed walks for these fictional coordinates, using path distance at 4.6 km/h. If a home moves, regenerate its access data before reusing the fixture. The local place index and basemap have regional coverage with more detailed tiles around central KL and Sunway. [Map and transit credits](public/credits.html)

## Verification and hosting

`npm run atlas:test` exercises the shared router and walks through the built export in Chromium, including private-path exclusions. Run `npx playwright install chromium` if the browser is missing. The [design proposal](https://github.com/mkuangdotcom/StayKL/pull/3) describes the first scope and routing comparison.

The deployable directory is `atlas/out`. The Cloudflare configuration in `atlas/wrangler.jsonc` serves these Static Assets and invokes the Worker for `/resolve`. It can be checked locally with `npx wrangler@4 dev --local --config atlas/wrangler.jsonc` after building. Production release and the private site's hosting are separate maintainer decisions.
