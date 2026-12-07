# Travel-time feasibility for Klang Valley

## What to build

Keep StayKL's existing single destination pin. Test whether offline timetable
routing improves on the current rail graph, averaged waits and walking
estimates. Start with trips from rental locations **to** a workplace or other
public destination. Scheduled journeys can differ by direction, so compute the
inbound values from those origins. Record the departure window in MYT. Support
an arrive-by model only after it has its own fixture checks.

The Singapore Travel Time Map computes a median over departures from 07:30 to
08:00 on a weekday and publishes one compressed array per starting cell. Each
array holds the outbound time to other cells. StayKL can use its own input data
and publish a static array of inbound times per supported destination. Moving
the time slider can filter that array locally. The existing routing can cover
pins outside an early precomputed area and supply itinerary legs. Compare its
results against the array before using both in the same view.
[Singapore implementation notes](https://github.com/Vorld/singapore-travel-time-map/blob/main/IMPLEMENTATION.md) ·
[r5py matrix documentation](https://r5py.readthedocs.io/stable/user-guide/user-manual/travel-time-matrices.html)

## Feed check

I downloaded the official Prasarana feeds on 8 December 2026 MYT and checked
stop-time references, Tuesday service and frequency records.

| Feed | Routes | Trips | Stops | What matters for a pilot |
| --- | ---: | ---: | ---: | --- |
| Rapid KL rail | 8 | 48 | 187 | Contains 106 frequency windows with 3–14 minute headways. Model waits from those headways. The checked calendar ends 31 December 2026. |
| MRT feeder bus | 91 | 6,291 | 2,119 | Contains dated stop times. Of 3,443 trips active that Tuesday, every trip had at least two timing rows. |
| Rapid KL bus | 139 | 2,119 | 4,109 | Contains 2,116 frequency windows with `exact_times=0`. Three trip templates had fewer than two timing rows overall. The API separately documents a known gap in the published feed. |

The counts are for the downloaded ZIPs. Schedule dates and frequency models affect
which sample windows can be compared. Check bus waiting and station entrances
against journeys observed on the ground. Geofabrik provides the OpenStreetMap
PBF for Malaysia, Singapore and Brunei. Clip it to Klang Valley for a larger
run. [Official GTFS documentation and CC BY 4.0 licence](https://developer.data.gov.my/realtime-api/gtfs-static) ·
[Geofabrik download](https://download.geofabrik.de/asia/malaysia-singapore-brunei.html) ·
[OpenStreetMap attribution and ODbL](https://www.openstreetmap.org/copyright)

## Local routing check

With r5py 1.1.7 and Java 21, a small central KL OSM extract and the Rapid KL
rail feed produced all nine travel times in a three-by-three test. The test
used a Tuesday 07:30–08:00 departure window, a 4.6 km/h walking speed and a
60-minute cap. The table compares three pairs against StayKL's current
estimator with uncached walking. The area and sample are small, and the times
are model outputs. Add measured journeys and feeder-bus transfers before
deciding which model to ship.

| Test pair | r5py | Current StayKL |
| --- | ---: | ---: |
| Pavilion KL → KL Convention Centre | 7 min | 9 min |
| Berjaya Times Square → KLCC LRT | 27 min | 26 min |
| Raja Chulan monorail → Conlay MRT | 17 min | 15 min |

## Storage estimate

The current rail and feeder stops span about 44 × 46 km. At 250 m resolution
that bounding box gives 32,736 cells before clipping. One byte per pair would
take about 1.07 GB raw for one all-pairs matrix and one time window. Eight
destination files over the same grid would take about 262 KB raw. Measure
compression, routing time and request cost separately. A wider footprint, a
finer grid and multiple time windows change those figures.

Begin with a few well-known destinations and direct, transfer, feeder and walk
fixtures. Record route availability, median absolute time error, any systematic
bias, and how responsive the map is on a phone. Start collecting observed legs
with wait time, transfers and route date so the comparison has ground truth.

## Licence and patent scope

Write StayKL's own job runner, data format and browser integration using the
public r5py API. r5py offers MIT as one of its licence options and Conveyal R5
is MIT. Keep their notices and attribute the datasets separately. Vorld's
application and pipeline are AGPL-3.0-only. If we incorporated that code, the
distribution terms would apply to the covered work and section 13 would apply
to a modified version users interact with over a network. Malaysia's Copyright
Act section 7(2A) excludes ideas and methods as such. An independent pipeline
lets StayKL choose its own code licence.
[Vorld's AGPL licence](https://github.com/Vorld/singapore-travel-time-map/blob/main/LICENSE) ·
[r5py licence](https://github.com/r5py/r5py#license) ·
[R5 licence](https://github.com/conveyal/r5/blob/dev/LICENSE) ·
[Malaysia Copyright Act](https://www.kpdn.gov.my/images/2024/awam/akta/myipo/Act%20332.pdf#page=22)

A preliminary search found a US application on job recommendations using
isochrones, US20200356581A1. The public index lists it as abandoned and shows
a US-only family. RAPTOR was published in 2012. A patent review for release
would check granted claims and legal status in the relevant markets through
their patent registers. The public publication search is limited.
[US publication](https://patents.google.com/patent/US20200356581A1/en) ·
[RAPTOR paper](https://www.microsoft.com/en-us/research/publication/round-based-public-transit-routing/) ·
[MyIPO patent search](https://www.myipo.gov.my/patent-search/)

## Covered-walk pilot data

The map overlay uses five OpenStreetMap ways in
[`data/covered-walks-klcc.json`](../data/covered-walks-klcc.json), retrieved on
8 December 2026 MYT. The GeoJSON feature IDs identify the original ways. The
data is © OpenStreetMap contributors and available under ODbL. The layer shows
mapped segments around Pavilion KL and KLCC. The venue guide documents the
corridors and access hours. [OpenStreetMap copyright](https://www.openstreetmap.org/copyright) ·
[KLCC Convention Centre directions](https://www.klccconventioncentre.com/visitors/getting-to-the-centre-and-car-parking)
