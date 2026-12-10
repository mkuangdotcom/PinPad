# Morning timetable pilot

Compare the atlas estimate with a door-to-door timetable search from each of 16 fictional homes to KLCC, KL Sentral or First Avenue in Bandar Utama. The pilot covers Wednesday 9 December 2026, every minute from 07:30 through 08:00 in Kuala Lumpur. Choose **Morning timetable** in the rental atlas or open the detailed comparison under **Map data**. [Results for all 48 pairs](RESULTS.md)

The Singapore Travel Time Map precomputes a median across a morning departure window using R5, a street network and scheduled transit. Its grid answers many origin and destination combinations cheaply in the browser. StayKL calculates journeys from the rental pins and a central KL map grid to three workplaces. It keeps each rental’s individual journey durations in seconds so a renter can change the departure minute or budget. StayKL implements its own transit search. [Singapore implementation](https://github.com/Vorld/singapore-travel-time-map/blob/03a05832d29399fe3424be104d088bbd3a17d8a1/IMPLEMENTATION.md) · [Singapore matrix computation](https://github.com/Vorld/singapore-travel-time-map/blob/03a05832d29399fe3424be104d088bbd3a17d8a1/traveltime-precomputation/matrix.py)

## Malaysian inputs

| Prasarana feed | Routes in the normalized archive | Timetable evidence |
| --- | ---: | --- |
| Rapid Rail KL | 8 | MRT, LRT, Monorail and Sunway BRT. All 48 trip templates use frequency bands. For example the weekday Kajang direction 0 template gives 360 seconds from 06:00 to 09:00, then 600 seconds until 17:00. |
| MRT feeder buses | 91 | All 6,291 trips in this archive have scheduled stop times. A transfer can miss an actual published departure. |
| Rapid Bus KL | 138 | 2,110 of 2,113 trip templates use frequency bands. The city feed's duplicate Sunway BRT route B1000 is excluded. |

The engine applies service calendars and date exceptions before routing. Trip and route counts above cover the archive, which includes other service days. The Malaysian portal documents some trips with missing stop times. The preparation script discards trips with fewer than two stops and retains the published order and times of usable trips. This pilot covers the three Prasarana feeds. KTMB, airport rail, disruptions and observed bus delays are outside its coverage. [Official feed catalogue and known gaps](https://developer.data.gov.my/realtime-api/gtfs-static) · [GTFS frequency semantics](https://gtfs.org/documentation/schedule/reference/#frequenciestxt)

## How a rental qualifies

1. Route the first and last walks on the clipped KL pedestrian network at 4.6 km/h. Also evaluate walking all the way. Access is capped at 35 minutes, final walking at 20, the complete journey at 90, and the number of boardings at four. A home or destination more than 50 m from its linked street has unknown access. Bayu, Kiara and Balau use the previously reviewed door walks for Bukit Bintang MRT. Seri Mansard's connection across mapped construction remains unknown. Internal station walking is unmeasured. [Entrance evidence](../../atlas/data/station-entrances/README.md)
2. Keep the published departure clocks on scheduled trips. For each frequency band, choose a reproducible offset within one headway and run the vehicles at that interval until the band ends. The 12 timetables are shared by all homes, destinations and departure minutes. Both directions retain their published stop order. The offsets describe plausible regular service. The resulting shares are sensitive to those 12 choices and do not measure punctuality.
3. For each workplace and timetable, scan trips from their last stop backwards. An alighting stop can finish with a walk or connect to a previously computed journey with one fewer boarding. Store only departures whose arrival cannot be matched or beaten by leaving later. At query time look up the earliest feasible boarding at each accessible stop. Allow at least 60 seconds to board after the first or transfer walk. Take the earliest destination arrival across those options and direct walking. [StayKL transit search](../../scripts/morning/StayKlRouter.java)
4. A modelled trip fits when its total seconds are at or below the chosen limit. Total time includes access, all waiting, riding, transfer walks and final walking. The table reports the median and the share of scenarios that fit. For each scenario the calculation can choose the best route with full knowledge of its departure times. A rider who commits to a single route may see different outcomes. A full window has 31 × 12 = 372 scenarios per home. A valid departure with no journey inside 90 minutes counts in that denominator and ranks above all reachable times. An unverified pin is shown as unknown and excluded from the comparison count.

### How the map gets its colours

Each of 4,368 grid squares represents a point about 275 metres from its neighbours. The search starts at the centre and tries the same walks, trips and departure times used for the homes. A centre without a verified street connection or a median within 90 minutes stays blank. An individual rental starts at its own pin and can have a different time from the middle of its square.

For each workplace, one small file holds 32 maps. The first covers the whole window, and each of the others covers one departure minute. A cell stores the first whole-minute slider setting that admits its median. The slider simply reveals already calculated squares. Light green, amber, red and deep red mark 15, 40, 65 and 90 minutes. A rental still qualifies using its exact median. The atlas checks the measured rental coordinates, workplace coordinates and service date before showing its times. New or relocated rentals need a replay. A shared snapshot identifier pairs the example trips with their original timings.

The trip sheet shows a real calculated example from the upper middle of the ordered journeys. For an even sample count, its time can differ from the median printed above it. Dotted walk segments and dashed ride segments on the morning map connect the stops in that example. [Area calculation](../../scripts/morning/MorningArea.java)

### Independent checks

The current atlas baseline comes from its shipped rental and destination routing code. A second calculation uses native Conveyal R5 v7.6 FastRaptorWorker on the same walking costs and realized timetables. Sharing inputs isolates differences in the transit search. The replay also independently checks all 13 distinct winning scheduled feeder legs against the active feed's boarding time, downstream stop and arrival. A small forward exhaustive search checks the StayKL algorithm on 4,344 synthetic cases, including a directional change of stop, overtaking, a loop, and restricted pickup or drop-off. [R5 release](https://github.com/conveyal/r5/releases/tag/v7.6) · [Comparison runner](../../scripts/morning/MorningPilot.java)

Across 16,740 journeys, StayKL and native R5 agree to the second on 16,668 and agree on the 30-minute classification on 16,739. R5 requires strictly more than 60 seconds to board. Running StayKL with the equivalent 61-second whole-second margin reproduces all 16,740 R5 durations. The one classification difference is Nila Studio to KL Sentral at 07:38 in timetable 10 of 12. Exactly 60 seconds before boarding T224 makes a 29m 29s journey possible, while the stricter margin gives 33m 29s. Agreement checks the computation on these inputs. Field travel times would be needed to evaluate accuracy for a real renter.

## Reproduce

Install Node 22, the repository dependencies and JDK 21 with both `java` and `javac` on PATH. From the repo root run:

```sh
npm ci
npm run atlas:morning -- --check
npm run atlas:morning -- --area --check
npm run atlas:build
npm run atlas:preview
```

Open [the local comparison](http://127.0.0.1:4181/morning). The browser needs just the static export. A rebuild verifies the four input checksums, compiles the search and runs both engines. Its first run downloads the SHA-256-pinned R5 release to the ignored cache. For an offline first run supply the release JAR explicitly with `npm run atlas:morning -- --check --r5-jar /path/to/r5-v7.6-all.jar`. Omit `--check` to regenerate the rental times, trip examples and report. Use `--area` to rebuild the three map files and grid description. The pilot uses no credentials or private listings.

A warm replay, including both engines, tests and checksum comparison, took 17 seconds on an Apple M1 with 16 GiB RAM, Node 22.24 and OpenJDK 21.0.10. Peak resident memory reported by macOS time was about 1.2 GiB. The rental timings are about 127 KiB uncompressed. The main map also loads about 356 KiB of trip examples in morning mode and 137 KiB of shading per selected workplace. Larger regions, additional workplaces and other date windows need separate measurement.

## Provenance and redistribution

- Prasarana Malaysia / Rapid KL via data.gov.my, licensed under CC BY 4.0. Source ZIP URLs and hashes are in the atlas network manifest. The smaller ZIPs retain routing fields and service calendars, normalize identifiers where absent, and omit presentation fields and unused stops. To recreate them from the three matching original ZIPs run `python3 scripts/morning/prepare_feeds.py /path/to/originals`. [Source manifest](../../atlas/public/assets/network.json) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) · [Normalized input hashes](../../atlas/public/assets/morning-inputs/sha256.json)
- Streets © OpenStreetMap contributors, from Geofabrik's 8 December 2026 Malaysia–Singapore–Brunei extract. Source SHA-256 is `1713dcf3065fbc16d2d15bdda2ff2153a887eef038b115d43e7f24622ea30f8d`. The clipped and filtered database is included under ODbL 1.0. [Bundled OSM extract](../../atlas/public/assets/morning-inputs/kl-walk.osm.pbf) · [Geofabrik extract](https://download.geofabrik.de/asia/malaysia-singapore-brunei/malaysia-singapore-brunei-261208.osm.pbf) · [OSM attribution](https://www.openstreetmap.org/copyright) · [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)

The OSM extraction used osmium 1.19.1 with libosmium 2.23.1. Coordinates below are longitude, latitude. The second command includes the ways' referenced nodes.

```sh
osmium extract -b 101.58,3.085,101.79,3.215 -s complete_ways malaysia-singapore-brunei-261208.osm.pbf -o kl.osm.pbf
osmium tags-filter kl.osm.pbf w/highway w/public_transport=platform w/railway=platform r/type=restriction n/barrier n/entrance -o kl-walk.osm.pbf
```
