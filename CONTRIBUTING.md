# Contributing to Pinpad

Read [AGENTS.md](AGENTS.md), the [decision log](docs/DECISIONS.md) and the
[desktop feature proposals](docs/FEATURES.md) for the work you’re proposing.

## Run locally

Use Node.js 22 to match the existing GitHub Actions workflow.

```sh
npm ci
npm run dev
```

Open http://localhost:3000. A fresh checkout has the bundled transit map and
an empty listing store. The app uses ignored JSON files under `.data/` when
Supabase credentials are absent. To test listing interactions, add a fictional
listing in the local `/admin` page. See the [README](README.md#storage) for the
optional Supabase and scraper setup.

Set your Git commit email to the GitHub-provided noreply address if you keep
your email private. Store any runtime credentials in an ignored local
environment file or repository secrets.

## Review workflow

1. Discuss the feature and agree on one observable outcome before implementation.
2. Create a focused branch from current `main`.
3. Open a PR with what changed, why, and the verification performed. A docs-only
   PR can establish the decision before implementation starts.
4. Merge into `main` only when the maintainer explicitly asks.

For code changes, run the checks relevant to the work, such as `npm run lint`,
`npx tsc --noEmit` and `npm run build`. For map changes, include a desktop
Playwright walkthrough. Headless Chromium needs `--use-gl=swiftshader` and
`--enable-unsafe-swiftshader` for MapLibre.

## Check the scraper database

In GitHub Actions, open **Scrape listings**, choose **Run workflow**, and select
**Only check Supabase connectivity and table access**. The job sends a read-only
request to the listings table. A successful check confirms the configured endpoint
and key can read that table. If DNS lookup fails, verify the project is active
and compare its current project URL with the repository’s `SUPABASE_URL` secret.

The scraper uses `save_scraped_listings` from [the database schema](supabase/schema.sql)
to save a rent and its history in one transaction. On a disposable local database
with the Supabase roles and schema installed, run
`psql -v ON_ERROR_STOP=1 -f scripts/test/supabase-prices.sql` to check rollback,
retries and manual visibility changes. The test rolls back its fictional records.
On a fresh disposable database,
`pgbench -n -c 8 -j 8 -t 100 -D n=0 -f scripts/test/supabase-concurrent.sql`
checks eight clients inserting the same rentals. It leaves 100 fictional records.
