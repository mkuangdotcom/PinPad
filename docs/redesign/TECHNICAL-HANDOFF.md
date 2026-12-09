# StayKL technical handoff

9 December 2026 · Technical review for the next engineering session

StayKL opens to an account-free desktop 2D map. A renter sets one destination, browses price pins and the rental sidebar, and checks whether a commute works. Covered Walks belongs on that map. The approved direction is to make the 2D experience fast, ship a dated public snapshot, and consider optional 3D later. [Routing and data format proposal](ROUTING-PILOT.md)

Use the repo's `AGENTS.md`, `docs/DECISIONS.md`, and `docs/FEATURES.md` for approved scope. The pilot, hosting choice, and release checks here are proposals. Bring implementation decisions back for review, then open a branch and PR for approved work. Merge into `main` only on the maintainer's instruction.

## Current implementation

| Area | How it works today | Where to start in the repo |
| --- | --- | --- |
| Map | Next.js 16 and React load a MapLibre map with OpenFreeMap tiles. Listings already use clustered GeoJSON layers. The desktop sidebar, selected pin and route details share app state. | `app/page.tsx`, `components/MapApp.tsx`, `components/MapView.tsx` |
| Destination | The map has a draggable pin and address search. Pin changes commit on `dragend`. The browser stores the destination locally. | `components/MapApp.tsx`, `components/MapView.tsx`, `lib/office.ts`, `app/api/geocode/route.ts` |
| Transit | Prasarana rail and MRT/LRT feeder GTFS generate the checked-in transit graph and map geometry. Browser routing uses a compact graph with fixed ride times, headways and transfer costs. | `scripts/gtfs-ingest.ts`, `data/rail*.json`, `lib/railGraph.ts` |
| Walking | The scraper caches some listing-to-station OSRM walking times. Other access legs use a distance-based estimate. | `scripts/lib/osrm.ts`, `scripts/scrape.ts`, `lib/geo.ts` |
| Heatmap | The browser builds an approximately 275 m grid from the transit graph when the destination changes and the heatmap is on. The slider filters the existing layer. The 250,000-cell value is a grid cap that triggers coarsening when exceeded. | `lib/travelTime.ts`, `components/MapApp.tsx`, `components/MapView.tsx` |
| Storage and auth | Current private app uses Vercel and Supabase, or gitignored `.data/` JSON locally. `proxy.ts` gates routes when `SITE_PASSWORD` is set. Listings and tracker APIs belong to the private app. | `lib/db.ts`, `proxy.ts`, `app/api/`, `supabase/schema.sql` |
| Scraping | CLI adapters cover iBilik, Mudah and Speedhome. The checked-in workflow is manual only and attempts iBilik and Mudah according to reachability. Existing request rates, jitter, caching and backoff are intentional. | `scripts/scrape.ts`, `scripts/config.ts`, `.github/workflows/scrape.yml` |

Refresh generated rail files with `npm run ingest:gtfs`. Read the local Next.js 16 docs identified in `AGENTS.md` before changing application code.

## Make desktop interactions fast

1. Baseline the initial usable map, destination change to updated results, and heatmap toggle on a fixed desktop/browser setup. Record warm and cold runs, data volume and p50/p95 for destination changes. Trace pan and zoom separately and look for long main-thread tasks while the map is moving.
2. Measure `routeToOffice`, listing evaluation, heatmap generation and MapLibre source updates individually. Keep the existing layers and clustering. Test collision-aware price labels at useful zooms and update the selected feature independently of ordinary pin styling. [MapLibre guidance for large GeoJSON](https://maplibre.org/maplibre-gl-js/docs/guides/large-data/)
3. If routing or heatmap generation blocks interaction, move those pure calculations into a Web Worker. Load the graph once per worker, version each destination request, discard stale responses after rapid pin moves, and keep the most recent confirmed results visible while the new results load. Keep slider changes as layer filters. Measure the benefit and the transfer cost before choosing a new grid format.
4. Define map placement and Google Maps input in the approved feature PR. A first parser can accept explicit latitude/longitude from recognized Maps URLs and check their range and the supported area. Keep address lookup and any short-link resolution behind a deliberately chosen, bounded service. The public Nominatim instance prohibits autocomplete and imposes an absolute maximum of one request per second. An explicit search, local station index or suitable provider can be evaluated for launch. [Nominatim policy](https://operations.osmfoundation.org/policies/nominatim/)

Test pin dragging, rapid destination changes, the slider, deep links if added, and consistency between the selected map pin and the sidebar. Keep the desktop baseline when evaluating a future mobile pass or a 3D toggle.

## Covered Walks pilot

Start in the KLCC–Bukit Bintang corridor. The KL Convention Centre documents the pedestrian tunnel from Suria KLCC and the LRT connection. Map that section and field-check how the connections continue. The public sources checked so far did not establish a licensed KL-wide covered-linkway dataset. Check with DBKL and Prasarana for a suitable feed before expanding. [KLCC access directions](https://www.klccconventioncentre.com/visitors/getting-to-the-centre-and-car-parking) · [DBKL open data](https://www.dbkl.gov.my/en/data-statistik/data-terbuka)

- Generate a small pedestrian layer from licensed OSM extracts and field-verified connections. Review access, levels, entrances and opening hours. Features can carry `covered`, `confirmed_open`, or `unknown` plus their source and date checked. A missing OSM tag remains unknown. Review ODbL attribution and obligations for the distributed derived data. [OSM covered tag](https://wiki.openstreetmap.org/wiki/Key:covered) · [OSM licence](https://www.openstreetmap.org/copyright)
- Ship the layer and its coverage boundary first. Show where shelter is confirmed and where mapping is incomplete. Validate that bridges and tunnels connect at their actual entrances so a 2D crossing never implies a pedestrian connection.
- For a later route comparison, split the walk at coverage changes and sum the length of covered, confirmed open and unknown segments. Report coverage with that unknown share. Compare quickest and more sheltered routes only where the graph supports both. Sun shade from the time of day, buildings and trees is a separate future model. [Singapore Undercover](https://www.hack.gov.sg/2026/undercover/)

## Public build, hosting and data

- **Recommended deployment** is a standalone public build on Cloudflare Workers Static Assets, with a reviewed listing snapshot and attributed transit data. The pilot's small data files can ship as static assets. Use R2 with a cacheable custom domain if the matrix warrants it. Compute routing tables offline. Estimate storage, request counts, and release retention before choosing an R2 setup. [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) · [R2 pricing](https://developers.cloudflare.com/r2/pricing/) · [R2 public buckets](https://developers.cloudflare.com/r2/buckets/public-buckets/)
- **Existing private runtime** is most straightforward on Vercel while it uses Next.js route handlers, cookie auth and Supabase. Evaluate a separate OpenNext move only if there is a benefit for that app. The adapter docs currently mark Next.js 16 `proxy.ts` support experimental. Test the exact runtime on staging, including anonymous access, sign-in/out, private API reads and mutations, and rollback. [OpenNext compatibility](https://opennext.js.org/cloudflare) · [Vercel Hobby](https://vercel.com/docs/plans/hobby)
- **Public data boundary** is a separate build using a field allowlist. Include only release-approved rent, coarse or permitted location, category, and attribution or a source link as appropriate. Keep lister names, phone numbers, copied descriptions, portal photos, raw exports, private tracker data and service-role credentials in private systems. Use fictional listings if permissioned inventory is unavailable. Portal terms and republication permissions need a per-source review. [iBilik terms](https://www.ibilik.com/term) · [Mudah terms](https://www.mudah.my/about/terms-of-service/) · [Speedhome terms](https://speedhome.com/privacy)
- **Release snapshot** follows a final maintainer-approved refresh of cleared sources. Build and validate a versioned artifact, then show the real data cutoff in Malaysia time in the app and README. After the final refresh, disable the upstream scrape workflow in GitHub and stop any maintainer-owned scheduler for that deployment. Keep the manual workflow file and CLI documented for forks to configure with their own approved sources, secrets and storage. The workflow is already unscheduled in Git. Its enabled state in GitHub and any local schedulers remain separate checks. [GitHub workflow controls](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/disable-and-enable-workflows)
- **Before opening the repo** rerun a redacted secret scan over release refs and build output. Rotate confirmed exposed credentials. Use the GitHub noreply address for future commits. Confirm exactly which private author/committer addresses belong to the maintainer before any history rewrite. Preserve public addresses and other contributors, and get approval before replacing published commit IDs. Decide the original code licence and document separate dataset and dependency notices. [GitHub email protection](https://docs.github.com/en/account-and-profile/how-tos/email-preferences/blocking-command-line-pushes-that-expose-your-personal-email-address) · [GitHub history guidance](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository)

## Suggested engineering order

1. Baseline the current map and record which interactions need work. Agree on desktop behavior and a reproducible fixture before changing routing or rendering.
2. Prepare a public build that uses fictional rentals and can be tested anonymously. Verify its build and network responses against the public data allowlist, including direct access to private paths and APIs.
3. Run the independent [timetable routing pilot](ROUTING-PILOT.md) and the small Covered Walks data audit. Use the results to decide whether scheduled routing and the overlay are ready, and which limitations to show.
4. Agree on the licence, hosting and publication steps. Publish the approved data snapshot and disable the upstream refresh when the maintainer gives the go-ahead.

For the portfolio, keep a short explanation of the algorithm and data provenance, reproducible before/after performance and route comparisons, and a sample issue template for a wrong route. More destinations, 3D, and any AI-assisted parsing of typed search can follow their own review after the core map works.
