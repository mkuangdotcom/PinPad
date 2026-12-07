# Decisions

Record decisions that affect product direction, architecture, data contracts or
release scope. Give each entry a date, status, reason and a check or condition
for revisiting it. Mark replaced decisions as superseded and link the successor.
Keep day-to-day work in issues and PRs.

## 001. Improve the 2D map first

**Accepted · 2026-12-07**

Keep 2D as the default. The current map already clusters listings in MapLibre
layers. Profile destination changes and low-zoom pan on a representative Android
device. Evaluate price labels at useful zoom levels and move the travel-time
surface calculation into a Web Worker if the trace confirms it blocks input.
Measure main-thread work and time to a usable map with the same fixtures before
and after. Plan a later release with an optional 3D view once the 2D interactions
are smooth. Keep 2D as the initial view.

## 002. Make the public map account-free

**Accepted · 2026-12-08**

Use fictional rooms and units, public destinations and attributed transit data
during development. Keep the private workspace and its storage separate. A public
viewer should be able to change the destination, use filters and inspect route
legs without an account, private database or scraper. See [decision 006](#006-ship-a-dated-listing-snapshot)
for the launch dataset.

## 003. Pilot mapped shelter on the walk to rail

**Accepted · 2026-12-08**

Put **Covered walks** in the map controls. Start with mapped segments around
Pavilion KL, the Convention Centre and KLCC. Verify levels, access hours and
continuity before using the overlay to route trips or calculate shelter coverage.
Treat time-dependent sun shade as a later experiment.

## 004. Host the demo as static assets

**Proposed · 2026-12-07**

Test a static demo on Cloudflare Workers Static Assets. Keep the existing
Next.js deployment in place while the demo is reviewed. Consider moving the
private app only after an OpenNext staging build verifies `proxy.ts`, write route
authorization, storage, geocoding and rollback. Compare real load times from
Malaysia before changing the deployment.

## 005. Use fixtures and measurements in the agent workflow

**Proposed · 2026-12-07**

Start with a repeatable Playwright walk-through and a small table of benchmark
commutes covering a direct ride, a transfer, a feeder trip and a walk-only
fallback. Give each task a baseline, a change and evidence. Put lint, typecheck,
build and deterministic checks in GitHub Actions first. Add a project skill if
the same multi-step procedure repeats. Consider a signed webhook when an external
consumer or data source needs to deliver events and can support retries.

## 006. Ship a dated listing snapshot

**Accepted · 2026-12-08**

When the maintainer decides to deploy, run one final refresh for sources that
permit public reuse. Export a reviewed versioned snapshot for the public build
using only fields cleared for release. Keep contact details, private notes and
unlicensed listing media in the private workspace. Use fictional listings if a
source cannot be cleared. Keep the code licence separate from data licences.

Record the successful collection time for each included source, the snapshot
version and the published data cutoff in the snapshot metadata. Show the cutoff
in the map and README in Malaysia time. If a source is skipped, label its older
data with its own cutoff or exclude it. Tell visitors that prices and
availability may have changed since collection.

Disable the upstream `Scrape listings` workflow after the final refresh and
retain its manual workflow file and scraper code for clones and forks. They can
run it against their own storage and source permissions. A deployment should
keep serving the same snapshot if a private scrape runs later. Verify that
before release.

## 007. Keep the map as the main interface

**Accepted · 2026-12-08**

Open directly to the existing map. Keep a single destination pin that users can
drag, place on the map, set by address search, or set with a Google Maps link.
Keep listings and filters next to the map on desktop and open them on demand on
a phone. Show optional map layers in the map controls. Verify the first view and
the destination flow at both viewport sizes.

## 008. Evaluate timetable-based travel times offline

**Proposed · 2026-12-08**

Test an independently written KL precomputation pipeline using the upstream
R5/r5py libraries and Malaysian data. Compare trips from rental locations to
a pinned destination against the current estimator and observed journeys.
Keep the test separate from production routing until its accuracy and data
coverage are measured. See [the feasibility notes](TRAVEL-TIME.md).
