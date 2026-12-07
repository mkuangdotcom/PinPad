# Stay — KL rentals by rail commute

Personal, private map for hunting rooms and units in Kuala Lumpur. Every listing is
plotted against the KL rail network with an estimated door-to-door commute to the
destination. Drag the yellow pin, pick a spot on the map, search an address, or
paste a Google Maps link. The default is First Avenue, Bandar Utama.
See [HOWTO.md](HOWTO.md) for the map controls.

Development workflow and local checks are in [CONTRIBUTING.md](CONTRIBUTING.md).
Product and architecture choices are recorded in [DECISIONS.md](docs/DECISIONS.md).

- **Map**: MapLibre + OpenFreeMap tiles; all 8 rail lines toggleable, drawn from the
  official GTFS feed in their official colors, plus toggleable MRT/LRT feeder-bus
  routes (headways derived from the schedule) and a travel-time heatmap — every
  ~275 m cell shaded by door-to-door minutes with a 15–90 min slider that filters
  instantly (`lib/travelTime.ts`; the surface recomputes only when the pin moves).
  **Covered walks** highlights mapped shelter around KLCC.
- **Commute**: walk to the nearest stations/stops (real OSRM foot routes, cached) +
  scheduled ride times from GTFS + transfer/wait penalties, Dijkstra over the
  network. Listings near the destination get a plain walking estimate instead.
- **Filters**: price, room type, source, max walk-to-rail, max door-to-door, keyword,
  tenant gender, max commitment (min-stay months), posted-within, starred only.
- **Per listing**: full route legs, price-history chart, shortlist star (synced via
  the DB), gender/min-stay when stated, lister phone/name where the source
  publishes them (iBilik, Mudah).
- **Outreach**: one-tap WhatsApp with a templated message (`lib/contact.ts`), and a
  `/tracker` pipeline page — status/channel/viewing/agreed-rent/utilities per
  contacted listing, with the auto-computed commute (manually overridable).
  Track/re-stage from the sidebar list, filter the map by pipeline stage, and
  edit a listing's address in the tracker — geocoding it moves the map pin and
  resets the walk cache so the commute recomputes.
- **Stats**: min/median/max, price histogram, median by nearest station — always for
  the current filter.
- **Sources**: the private workspace can import iBilik, mudah.my (rooms and
  apartments with area-centroid pins) and SpeedHome (exact pins and structured
  tenancy fields). Use the quick-add form at `/admin` for manual listings.

One account gates the site: `ADMIN_USERNAME` + `SITE_PASSWORD`. Everything runs on
free tiers: Vercel Hobby, Supabase free, data.gov.my GTFS, OpenFreeMap, FOSSGIS
OSRM, Nominatim.

## Commands

```bash
npm run dev            # app on http://localhost:3000
npm run ingest:gtfs    # refresh data/rail.json + rail-graph.json from data.gov.my
npm run scrape         # scrape iBilik + mudah.my + SpeedHome, compute walk times
npm run scrape -- --source=ibilik --areas=kuala-lumpur/ttdi --max-pages=1  # targeted
npm run scrape -- --refresh                                 # re-fetch known listings too
npm run build          # production build
```

mudah.my and SpeedHome load through headless Chromium — run
`npx playwright install chromium` once before scraping locally.
Scraper areas, page caps, and rate limits live in `scripts/config.ts`.

## Storage

With no env vars set, data lives in `.data/*.json` (gitignored) — fine for
local-only use. Set `SUPABASE_URL` + `SUPABASE_SERVICE_KEY` and both the app and
the scraper switch to Supabase, which is what the deployed site uses.

## Public release plan

The public map will open without an account and use 2D by default. The release
will carry a dated, read-only snapshot of listings cleared for public reuse.
Use fictional listings while developing and if no source is cleared. The map
and README will show the snapshot's actual data cutoff in Malaysia time.
Prices and availability can change after that date.

The [travel-time feasibility notes](docs/TRAVEL-TIME.md) record the KL feed check
and a proposal for testing timetable-based commute estimates.

When the maintainer approves deployment, refresh the approved sources once,
review the export, and deploy the versioned snapshot. Disable the upstream
`Scrape listings` workflow after the final refresh. The
[manual workflow file](.github/workflows/scrape.yml) and scraper remain in the
repo so clones and forks can run them with their own credentials and
source permissions. See the [snapshot decision](docs/DECISIONS.md#006-ship-a-dated-listing-snapshot).

## Deploying a private workspace

1. **Supabase**: create a free project at supabase.com → SQL editor → paste and run
   `supabase/schema.sql`. Grab *Project Settings → API*: the URL and the
   `service_role` key. (Re-running the file on an existing project is safe — it
   also applies column upgrades, so do that after pulling schema changes.)
2. **Local `.env.local`**: set `SUPABASE_URL`,
   `SUPABASE_SERVICE_KEY`, `SITE_PASSWORD`, `ADMIN_USERNAME`. Run `npm run scrape`
   once to fill the DB.
3. **Vercel**: push this repo to GitHub → vercel.com → *Import project* → add the same
   four env vars → deploy. The site reads Supabase live, so scrapes appear without
   redeploying.

## Run the scraper in your copy

- **Locally.** Run `npm run scrape` with the sources you have permission to use.
  With no Supabase credentials the scraper saves to `.data/`. The optional
  `./scripts/install-launchd.sh` installs a daily job on your Mac at 09:23 MYT
  and logs to `.data/scrape.log`.
- **GitHub Actions.** Enable Actions and `Scrape listings` on your copy's default
  branch. Add both `SUPABASE_URL` and `SUPABASE_SERVICE_KEY` as Actions secrets
  for your own database, then select **Actions → Scrape listings → Run workflow**.
  The workflow is manual. It runs iBilik and Mudah when iBilik is reachable
  from the runner and runs Mudah alone otherwise. The runner's local files
  are temporary, so set both secrets to retain the output.

## How the pieces fit

```
GitHub Actions manual ┐
Mac launchd job ──────┼─► scripts/scrape.ts ─► Supabase ◄─ Next.js on Vercel
manual npm run scrape ┘    (adapters/*.ts)    (or .data/)   map + /admin
                                                  ▲
scripts/gtfs-ingest.ts ─► data/rail*.json ────────┴─ shipped with the app
```

- `lib/railGraph.ts` — the commute engine (Dijkstra, transfers, headways, legs).
- `lib/db.ts` — one storage interface, file + Supabase backends.
- `scripts/adapters/ibilik.ts` — the source adapter pattern; add a new site by
  implementing `listPage()` + `fetchDetail()` and registering it in `scrape.ts`.
- Scraping is polite: ~1 request / 1.6 s with jitter, retries with backoff,
  personal use only.
