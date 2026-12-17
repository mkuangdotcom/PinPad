# Private tracker

The root Next.js app is a password-protected workspace for hunting rooms and units. It plots each listing against the full KL rail and feeder-bus network, computes a door-to-door commute to your destination (First Avenue, Bandar Utama by default) and keeps your outreach in one place. The usage guide for people is [HOWTO.md](../HOWTO.md).

## What it does

- **Map.** MapLibre with OpenFreeMap tiles. All rail lines can be toggled in their official colours, plus MRT and LRT feeder buses and a travel-time heatmap that shades each ~275 m cell by door-to-door minutes (`lib/travelTime.ts`).
- **Commute.** A walk to nearby stations or stops (OSRM foot routes, cached), scheduled ride times from GTFS, and transfer and wait penalties, searched with Dijkstra (`lib/railGraph.ts`). Homes near the destination get a direct walking estimate.
- **Trusted pins only.** iBilik ads without an address and every Mudah ad sit on an area-level pin, shown with a grey ring and no station walk or commute. Move the pin to the building and the walk returns. Later scrapes keep a pin moved by hand. See [decision 005](DECISIONS.md#005-station-walks-need-a-trusted-pin).
- **Filters.** Price, room type, source, walk to rail, door to door, keyword, tenant gender, minimum stay, posted within, starred and tracker stage.
- **Per listing.** Route legs, price history, shortlist star, gender and minimum stay when stated, and the lister's phone and name where the source publishes them (iBilik, Mudah).
- **Outreach.** One-tap WhatsApp with a templated message (`lib/contact.ts`) and a `/tracker` pipeline page with status, channel, viewing time, agreed rent, utilities and an overridable commute.
- **Manual listings.** Use the quick-add form at `/admin`.

One account gates the local site: `ADMIN_USERNAME` and `SITE_PASSWORD`. Listings live in `.data/` unless you set Supabase. Transit and map data come from data.gov.my GTFS, OpenFreeMap, FOSSGIS OSRM and Nominatim.

## Commands

```bash
npm run dev            # app on http://localhost:3000
npm run scrape         # iBilik + Mudah + SpeedHome, then walk times
npm run scrape -- --source=ibilik --areas=kuala-lumpur/ttdi --max-pages=1  # targeted
npm run scrape -- --refresh                                 # re-fetch known listings too
npm run scrape -- --dry-run                                 # counts without writing
npm run scrape:test                                         # offline scraper tests
npm run ingest:gtfs    # regenerate data/rail.json + rail-graph.json
```

Mudah and SpeedHome load through headless Chromium. Run `npx playwright install chromium` once, and on Linux `npx playwright install-deps chromium`. Scraper areas, page caps and request pacing live in `scripts/config.ts`.

Scrapes save usable listings and exit with a nonzero status for source or storage failures, even when some results were saved. Absence from a scan leaves a stored listing as it was. Use **Mark gone** in `/admin` to deactivate a listing and **Restore** to bring it back. iBilik details are refreshed at most every 20 hours.

## Storage

With no environment variables, data lives in `.data/*.json`, which Git ignores. That is the usual setup. Set `SUPABASE_URL` and `SUPABASE_SERVICE_KEY` only if you still want a cloud copy; both the app and the scraper then switch to Supabase.

Apply [supabase/schema.sql](../supabase/schema.sql) in the Supabase SQL editor before the first scrape and after pulling schema changes. Re-running it on an existing project is safe. Supabase free projects pause after about seven days without traffic.

## Running it

1. `npm ci` and `npx playwright install chromium`.
2. Optional: set `SITE_PASSWORD` and `ADMIN_USERNAME` in `.env.local`.
3. `npm run scrape` once, then `npm run dev` on http://localhost:3000.
4. To refresh later, run `npm run scrape` again, or install the macOS job with `./scripts/install-launchd.sh` (daily at 09:23, logs to `.data/scrape.log`).

Public map: [https://pinpad-kl.pages.dev](https://pinpad-kl.pages.dev).

## How the pieces fit

```
macOS launchd job ──────┐
npm run scrape ─────────┼─► scripts/scrape.ts ─► .data/ ◄─ Next.js app
                        │    (scripts/adapters)         map, /tracker, /admin
scripts/gtfs-ingest.ts ─► data/rail*.json ──────────────┘
```

Add a source by implementing `listPage()` and `fetchDetail()` in `scripts/adapters/` and registering it in `scripts/scrape.ts`. Requests are paced at about one every 1.6 seconds with jitter, and OSRM at one per second.
