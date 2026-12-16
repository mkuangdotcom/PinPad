# Stay — KL rentals by rail commute

## Try the rental map

From a fresh clone, install Node.js 22 or newer with npm, then run this in the repository folder.

```sh
npm run demo
```

Open the local URL printed in the terminal. The command installs the locked dependencies and Chromium on first use, refreshes the rental offers and starts the map on an available port. No API keys or database setup are needed. Run it again for fresh listings. Press Ctrl+C to stop. [Atlas walkthrough](atlas/README.md)

On a fresh Linux machine, Chromium may need system libraries to open SpeedHome. If Playwright reports missing libraries, run `npx playwright install-deps chromium` from the repository after the first setup, then rerun `npm run demo`. [Playwright Linux setup](https://playwright.dev/docs/browsers#install-system-dependencies)

## Private workspace

Personal, private map for hunting rooms and units in Kuala Lumpur. Every listing is
plotted against the full KL rail network with a computed door-to-door commute to the
destination (default: First Avenue, Bandar Utama — drag the yellow pin or search an
address to change it). Usage guide for humans: [HOWTO.md](HOWTO.md).

See [CONTRIBUTING.md](CONTRIBUTING.md) for local setup and the PR workflow,
[the decision log](docs/DECISIONS.md) for agreed direction, and
[desktop feature proposals](docs/FEATURES.md) for discussion.

- **Map**: MapLibre + OpenFreeMap tiles; all 8 rail lines toggleable, drawn from the
  official GTFS feed in their official colors, plus toggleable MRT/LRT feeder-bus
  routes (headways derived from the schedule) and a travel-time heatmap — every
  ~275 m cell shaded by door-to-door minutes with a 15–90 min slider that filters
  instantly (`lib/travelTime.ts`; the surface recomputes only when the pin moves).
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
- **Sources**: the scraper supports iBilik (area-level pins when the ad gives no
  address, shown without station walks), mudah.my (rooms and apartments with
  area-centroid pins, also shown without station walks) and SpeedHome (exact pins and structured tenancy fields).
  Use the quick-add form at `/admin` for manual listings.

One account gates the site: `ADMIN_USERNAME` + `SITE_PASSWORD`. Everything runs on
free tiers: Vercel Hobby, Supabase free, data.gov.my GTFS, OpenFreeMap, FOSSGIS
OSRM, Nominatim.

## Public atlas

Pinpad maps four real DBKL housing developments. The catalogue was checked on **12 December 2026 (MYT)**. The local atlas reads advertised SpeedHome rentals in Kuala Lumpur and Petaling Jaya, Roomz rentals in six rail-side areas, BeLive rooms and Sepang council apartment notices without signing in. Each result links to its original offer. Open **Map data** for each publisher’s count and refresh time. See the [current sources and local preview](atlas/README.md#current-rental-notices).

## Commands

```bash
npm run dev            # app on http://localhost:3000
npm run ingest:gtfs    # refresh data/rail.json + rail-graph.json from data.gov.my
npm run scrape         # scrape iBilik + mudah.my + SpeedHome, compute walk times
npm run scrape -- --source=ibilik --areas=kuala-lumpur/ttdi --max-pages=1  # targeted
npm run scrape -- --refresh                                 # re-fetch known listings too
npm run scrape -- --dry-run                                 # show counts without writing
npm run scrape:test                                         # offline scraper tests
npm run build          # production build
```

mudah.my and SpeedHome load through headless Chromium — run
`npx playwright install chromium` once before scraping locally.
Scraper areas, page caps, and rate limits live in `scripts/config.ts`.

For a private Mudah refresh, run `npm run scrape -- --source=mudah --skip-walk`.
Add `--dry-run` to check counts without saving listings. The reader covers the KL
and Selangor room and apartment directories. Each result links to its original ad.
Mudah gives a neighbourhood for the listings, so the map marks their pins as
approximate. A walk from an area pin is only a neighbourhood estimate. City-only
labels cannot establish a pin. Previously saved ads with the known incorrect
Bukit Jalil position remain readable with the location marked unverified. See the
[Malaysia rental source survey](docs/data/malaysia-rental-platforms.md) for the
original targets, tested coverage and links to each publisher.

Scrapes save usable listings and report a nonzero exit status for source or
storage failures, even when some results were saved. The source indexes cover
a limited set of listings, so absence from a scan leaves the stored listing as
it was. Use **Mark gone** in `/admin` to deactivate a listing and **Restore**
to reactivate it. Scrapes can still refresh a hidden listing's details.
The 20-hour iBilik detail refresh window starts at the last successful
detail check.

## Storage

With no env vars set, data lives in `.data/*.json` (gitignored) — fine for
local-only use. Set `SUPABASE_URL` + `SUPABASE_SERVICE_KEY` and both the app and
the scraper switch to Supabase, which is what the deployed site uses.

Before the next Supabase scrape, apply the updated [schema](supabase/schema.sql)
in the SQL editor. It adds a private function that saves each batch of rentals
and their price changes together. A failed batch can be retried.

When upgrading a local JSON store, stop the older app and any running or
scheduled scraper (including the Mac job). Restart them on the updated version.
The first successful write imports `listings.json` and `price-history.json`
into `.data/listings-store.json`. Older versions still write to the original
files, while the updated app reads the new snapshot.

## Deploying (one-time, ~15 minutes)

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
4. **Refresh options** (both can use the same DB):
   - *GitHub Actions*: enable the [Scrape listings workflow](.github/workflows/scrape.yml)
     in your copy and add `SUPABASE_URL` and `SUPABASE_SERVICE_KEY` as repository
     Actions secrets. Start it manually from **Actions → Scrape listings**.
     It runs iBilik and Mudah if iBilik is reachable from the runner, or Mudah alone.
     Set both secrets to keep the output after the runner exits.
   - *This Mac* (reliable fallback): `./scripts/install-launchd.sh` — daily at 09:23,
     logs to `.data/scrape.log`.

Note: Supabase free projects pause after ~7 days without API traffic; a working daily
scrape keeps the project awake.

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
