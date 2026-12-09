# StayKL desktop redesign

**Proposal for review · 9 December 2026.** Build the first end-to-end rental search around the desktop design. A renter can set a destination, choose MRT Kajang, and see which homes meet both a station-walk limit and a total commute limit. That gives us a specific way to judge the UI and the routing together. The accepted public launch scope is in the [decision log](../DECISIONS.md).

![StayKL desktop atlas with Kajang highlighted and matching sample homes in the sidebar](kajang-line.png)

## Run the saved design

The [review archive](staykl-atlas-review.zip) contains the editable HTML, CSS and JavaScript, local map tiles, typefaces, notices and 16 fictional rentals. From the repository root, run the following with Node 22.

```sh
review_dir=$(mktemp -d)
unzip -q docs/redesign/staykl-atlas-review.zip -d "$review_dir"
STAYKL_REVIEW_PORT=4180 node "$review_dir/staykl-atlas/serve.mjs"
```

Open the [2D atlas](http://127.0.0.1:4180/), [destination search](http://127.0.0.1:4180/?search=1) or [Kajang filter](http://127.0.0.1:4180/?line=KGL). These links use the port set above. The README inside the archive uses the standalone default of 4178. Expanding a shortened Google Maps URL requires an internet connection. The prototype's estimated journeys, illustrative shelter layer and data vintages are described in its README. The schedule inspection below used separate downloads.

The archived router considers direct walks of up to 35 minutes. At destination `3.11, 101.69` it gives Kapas Suite a 57-minute transit commute and omits its approximately 46-minute direct walk. The implementation should consider direct walking across the full 60-minute slider range. Use this case alongside the Kajang fixture.

## First implementation PR

Start with the public frontend and a small, versioned data contract. Port the atlas into React and reuse MapLibre, the existing TypeScript commute engine and the existing filters where their semantics match. Give the public atlas its own Next.js static-export target in this repo. The current Next app fetches private listings and outreach data and has a password proxy, cookies and mutation routes. Feed the public build a reviewed, allowlisted snapshot at build time. Test the public output anonymously, including direct requests to private paths, and check its JSON fields against the allowlist. [Next.js static exports and supported features](https://nextjs.org/docs/app/guides/static-exports)

| Renter action | What the first build should demonstrate |
| --- | --- |
| Set one workplace | The map opens in 2D. Search a station or place, paste coordinates or a Google Maps pin, drop a point or drag the pin. The last confirmed destination wins if calculations finish out of order. |
| Find homes near Kajang | Keep enabled connecting lines faintly visible. Rent, station-walk and total-commute limits combine. Use one result set for the list, count and pins. An empty result offers a way to change the limits. |
| Select a home | Show the named station and the walk to it. In the trip details show the fastest trip to the destination, including its actual boarding stop, waits, transfers and final walk. A home can qualify for Kajang while its fastest trip uses another line or direct walking. |
| Explore the map | Keep the sidebar available, let the renter pan and zoom, and keep Covered Walks on the map. Start with dated or explicitly illustrative KLCC segments. Unknown shelter and unmapped areas stay visible as such. The saved design includes 3D for comparison after measuring the 2D build. |

Use the 16 homes as a repeatable fixture. At the 30-minute commute limit to the Twin Towers and a 15-minute Kajang station walk, the **saved design returns five**. Compare their identities, walk sources and routes when porting. Record initial usable-map time and median/p95 time from a committed pin change to updated results on a named desktop, with data size and browser version. Check that adjusting a limit updates results without recomputing routes. A new dataset can legitimately change which homes qualify.

## Routing work immediately after the first slice

1. **Fix direction and walking access first.** Preserve the ordered stops and route identity for each service pattern, including loops and shared stops. A destination-based search with fixed costs can traverse incoming edges. Test rental-to-pin and pin-to-rental separately. Cache walks to accessible station entrances across plausible candidates, and distinguish street-routed access, distance estimates and approximate listing pins. A one-way feeder and a station across a busy road are better tests than another straight rail trip. [Malaysian feed audit](TRANSIT-DATA.md)
2. **Compare a timetable pilot against the existing estimate.** Compute trips from home origins to KLCC, KL Sentral and Bandar Utama over a named weekday 07:30–08:00 departure window in Malaysia time. Honour service dates, directional transfers, scheduled departures and frequency bands. Compare walk-only, direct MRT, interchange, feeder, city bus and unreachable trips. Report impossible legs and homes whose 30-minute eligibility changes, alongside absolute timing differences, coverage and compute cost. Compare selected cases with operator information or observed trips before promoting the pilot. [Routing pilot design](ROUTING-PILOT.md) · [r5py travel-time matrices](https://r5py.readthedocs.io/stable/user-guide/user-manual/travel-time-matrices.html)
3. **Try one extra feature if the pilot works.** For a home near the cutoff, answer “How often does this fit my morning?” Sample departures across the chosen window and show the share of modelled journeys under the renter's limit. Include valid departures with no reachable journey as misses and distinguish missing data. This measures sensitivity to departure time. Actual punctuality would require observations.

An arbitrary pin still needs a result outside the three pilot destinations. Fall back to the current labelled estimate and expose the calculation source in trip details. Keep the scenario, dataset version, walking method and unreachable/unknown status with each result. Use the same scenario for both the listing total and detailed legs, or label the two calculations when comparing engines. Measure the cost of a regional matrix before committing to one. [Technical handoff](TECHNICAL-HANDOFF.md)

## Deployment proposal

Use **Cloudflare Workers Static Assets** for the public atlas. Build the allowlisted listing snapshot and transit files offline. When a renter moves the pin, the browser can recompute journeys from its loaded graph and reapply the filters. Serve map and data files directly. Reserve a small Worker endpoint for expanding Google Maps short links with bounded redirects, allowed hosts and timeouts. Cloudflare lists static asset requests as free and unlimited, with separate limits and billing for Worker execution. [Static Assets billing](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/)

Start with versioned files alongside the frontend. Cloudflare's Free plan currently allows 20,000 static files per Worker version and 25 MiB per file. If measured routing tables outgrow those limits or need independent releases, consider R2 behind a cacheable custom domain. Publish a manifest with the real listing cutoff in MYT, transit service dates, hashes and attribution. Retain the previous frontend and matching dataset for rollback. [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) · [R2 public serving](https://developers.cloudflare.com/r2/buckets/public-buckets/)

Keep the private Next 16 app on Vercel/Supabase during this work. A move to Cloudflare through OpenNext would need its own staging tests for the password proxy and private API writes. OpenNext currently describes Next 16 proxy support as experimental. The public map can go ahead independently. [OpenNext compatibility](https://opennext.js.org/cloudflare)

The first scope decision is whether to ship the Kajang rental flow for internal review with the current engine and labelled walking estimates. The next review can use that working map and the directional-route test cases to decide on wider timetable coverage and production hosting.
