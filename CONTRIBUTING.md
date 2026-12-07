# Contributing

Start with the relevant issue, [AGENTS.md](AGENTS.md), and the affected entry in
the [decision log](docs/DECISIONS.md). Keep changes small enough to reproduce and
review in one pass.

## Run locally

Use Node.js 22, which matches GitHub Actions.

```bash
npm ci
npm run dev
```

Open http://localhost:3000. Without Supabase credentials, the app uses ignored
JSON files under `.data/`. A fresh clone opens with an empty map. To try listing
interactions, add a fictional listing at `/admin` locally. The checked-in GTFS
output is enough to work on the map and transit network. Local development and UI
review need neither production credentials nor a scraper run.

To use a private email on GitHub, set the repository's commit email to the
GitHub-provided noreply address from your account's email settings. Keep local
environment files and listing exports out of Git.

## Work in small slices

1. Describe one observable outcome and how to check it. For a routing change,
   name the itinerary or fallback that should behave differently.
2. Start a focused branch from current `main`. Reproduce the issue with
   fictional listings or public landmarks.
3. Make the change and run the relevant checks. Capture before and after evidence
   for a speed change. For UI changes, include a mobile screenshot or short clip
   if it helps the reviewer.
4. Open a PR with the problem, the change, the checks run and any limits. Link
   the issue and update the decision log only when the change affects a durable
   product, data or architecture choice.

Merge into `main` only when the maintainer explicitly asks.

## Checks

```bash
npm run lint
npx tsc --noEmit
npm run build
```

For map work, check destination changes, filter changes and listing selection
in Playwright. With headless Chromium, pass `--use-gl=swiftshader` and
`--enable-unsafe-swiftshader` for MapLibre. Check a narrow viewport as well as a
desktop viewport. For generated transit data, use `npm run ingest:gtfs` and
review changes to coverage, stations and routing assumptions.

Report suspected credential exposure privately to the maintainer. Use filenames
and impact in the report and omit credential values and renter contact details.
