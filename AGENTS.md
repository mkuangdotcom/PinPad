<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# Stay — project notes

Personal KL rental-finder map. See README.md for architecture and commands.

## Start here

- Read [DECISIONS.md](docs/DECISIONS.md) for product decisions and open proposals.
- Read [CONTRIBUTING.md](CONTRIBUTING.md) for local setup, review and verification.
- Work in small slices. Start with a user-facing outcome and one way to check it.
  Keep durable decisions in the decision log and task status in the issue or PR.
- Use a feature branch and open a PR for contributions. Merge into `main` only
  when the maintainer explicitly asks.

## Boundaries

- Treat the existing deployment as a private workspace. Use fictional listings
  and public landmarks in tests, screenshots, preview builds and public logs.
  See [decision 006](docs/DECISIONS.md#006-ship-a-dated-listing-snapshot) for the
  reviewed public release data.
- Keep keys, contact details, raw listing exports and local state out of Git.
  The browser must only receive credentials intended for public clients.
- Changes to routing should state which walk model, schedule, waiting and
  transfer assumptions they affect. Keep approximate locations and fallback
  walk estimates visible in the UI.
- Run the smallest relevant check first. For map interactions, also verify a
  narrow mobile viewport. Report failures and checks you could not run.

## Implementation notes

- **Next 16 quirks already handled here**: `proxy.ts` replaces `middleware.ts`
  (deprecated); fonts are self-hosted in `app/fonts/` via `next/font/local`
  (build-time Google Fonts fetches fail in sandboxed environments).
- **Storage switches on env**: no `SUPABASE_URL`/`SUPABASE_SERVICE_KEY` → JSON files
  in `.data/` (gitignored); with them → Supabase. One interface: `lib/db.ts`.
- **`data/rail*.json` are generated** by `npm run ingest:gtfs` — never hand-edit;
  re-run the script instead. They include the MRT/LRT feeder-bus network
  (rapid-bus-mrtfeeder GTFS; headways derived from weekday departures). The commute
  engine (`lib/railGraph.ts`) is pure and shared by the browser and the scraper.
- **Scraper etiquette is deliberate** (`scripts/config.ts`): ~1 req/1.6s + jitter,
  detail pages skipped if seen in the last 20h, OSRM capped at 1 req/s. Keep it that
  way — the sources and free routing servers are shared infrastructure.
- **SpeedHome specifics**: 403s plain HTTP → Playwright; list-page `__NEXT_DATA__`
  (`propertyList.content`) is fully structured — real coords, tenant gender,
  `minRentalDuration` — zero detail fetches. `?page=N` pagination is flaky for KL.
- **mudah.my specifics**: 403s plain HTTP → list pages load via headless Chromium
  (Playwright); all fields come from list-page `__NEXT_DATA__` so no detail-page
  requests are made; no coordinates published → pins are Nominatim area-centroids
  with deterministic jitter, flagged in `notes`. Rooms ads carry `phone` directly;
  apartments-condos ads omit it but ~80% write the number in `body` —
  `phoneFromText()` regex-extracts it (their detail pages do publish a structured
  phone if that residual ever matters).
- **iBilik specifics**: area pages are server-rendered (15 cards/page), price lives in
  RSC flight data (`"price":N,"priceUnit":"month"`), coordinates in a Google Maps
  `query=lat,lng` link, photos on `assets-prod` or `legacy-assets` hosts. Datacenter
  IPs are sometimes 403'd — the GitHub Actions workflow probes reachability first.
- **Verify UI changes with Playwright** (installed in the session scratchpad, needs
  `--use-gl=swiftshader --enable-unsafe-swiftshader` for MapLibre in headless).
