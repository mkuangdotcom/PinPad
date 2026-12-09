# Malaysian transit data for the redesign

On 9 December 2026 (MYT) we downloaded the three Prasarana GTFS Schedule ZIPs below from data.gov.my. Counts are distinct route records with at least one trip that has stop times on that Wednesday, after applying service calendars and exceptions. The dates are calendar bounds in the downloaded files. Each agency declares `Asia/Kuala_Lumpur`. These observations describe the files available that day. The operator updates the feeds as required and the portal licenses them under CC BY 4.0. [Government feed catalogue and licence](https://developer.data.gov.my/realtime-api/gtfs-static)

| Download | Routes | Service evidence | Last calendar date in this download |
| --- | ---: | --- | --- |
| [Rapid KL rail and BRT](https://api.data.gov.my/gtfs-static/prasarana?category=rapid-rail-kl) | 8 | MRT, LRT, monorail and Sunway BRT. Frequency bands and ordered stop times. | 31 Dec 2026 |
| [MRT feeder buses](https://api.data.gov.my/gtfs-static/prasarana?category=rapid-bus-mrtfeeder) | 91 | 6,291 trip IDs across the feed, each with stop times. The calendar includes date exceptions. | 15 Jan 2027 |
| [Rapid KL city buses](https://api.data.gov.my/gtfs-static/prasarana?category=rapid-bus-kl) | 139 | 2,116 of 2,119 trip IDs have stop times. All 2,116 frequency rows specify headway-based operation. Includes a Sunway BRT record. | 31 Mar 2027 |

Route records across feeds can describe the same service. For example, city route `B1000` and rail route `BRT` both describe Sunway. Namespace raw stop, trip and route IDs by feed. Curate a shared public service identity before counting services or offering routes. The portal separately documents the removal of roughly 2% of city-bus trips from stop times. The count of unmatched trip IDs above measures a different quantity. Show feed attribution and coverage in the map data panel. KTMB publishes a separate static feed that could support a later Komuter expansion. [Government feed notes](https://developer.data.gov.my/realtime-api/gtfs-static)

## Two cases for the routing pilot

- **MRT Kajang toward Kajang.** For `KGL_MonFri_0` the rail file gives a 360-second headway from 06:00–09:00 and 600 seconds from 09:00–17:00. At 07:45, a uniform-arrival approximation gives a three-minute expected wait. At 10:00 it gives five. Use the active band and identify these as modelled waits. When a feed uses scheduled departures, board the next feasible trip after the walking or transfer leg. [Rail feed](https://api.data.gov.my/gtfs-static/prasarana?category=rapid-rail-kl) · [GTFS frequency semantics](https://gtfs.org/documentation/schedule/reference/#frequenciestxt)
- **T117 at MRT Jinjang.** In feeder trip `261030010053S10`, stop 1 is MRT Jinjang Pintu B at 10:00:00, stop 14 is Depoh Bas MRT Jinjang at 10:11:58, and stop 15 returns to Pintu B at 10:13:00. The last segment takes 62 seconds toward the station. Reversing that edge would invent a 62-second outbound ride on that trip. Test the segment in both directions and keep walking available as an independent choice. The current ingest sorts each stop pair before averaging ride time, and the graph constructor adds both directions. An accurate fix needs the trip order at import as well as direction in the calculation. [Feeder feed](https://api.data.gov.my/gtfs-static/prasarana?category=rapid-bus-mrtfeeder) · [Current importer](../../scripts/gtfs-ingest.ts) · [Current graph](../../lib/railGraph.ts)

Validate the chosen service date, exceptions, times after 24:00, station entrance access and feasible transfers before running a scenario. Mark incomplete trips and record the share usable by route. A dated snapshot can support a historical weekday comparison even after its calendar expires. Later travel dates require a feed covering those dates. Malaysia's realtime endpoint documents vehicle positions for city and feeder buses and reports that Rapid KL rail realtime is unstable. Use static schedules for this rental decision. Live delays would need a separate source and validation. [Realtime coverage](https://developer.data.gov.my/realtime-api/gtfs-realtime)

## Reproducing the file checks

Fetch each ZIP from the table and compare its SHA-256 before comparing counts. In `calendar.txt`, select the service IDs for 2026-12-09, then apply `calendar_dates.txt` additions and removals where present. Join to `trips.txt` and `stop_times.txt` by trip ID within each feed. Count distinct route IDs. For a route example, order one trip's stops by numeric `stop_sequence` and join the matching frequency rows. A changed digest identifies a new input to inspect.

| ZIP category | SHA-256 of the downloaded ZIP |
| --- | --- |
| `rapid-rail-kl` | `07dc2483d9164a52e0e162ef1ba9aae44078a07faba161e2d3d6e48d39d015f1` |
| `rapid-bus-mrtfeeder` | `07be90cb5d1462539f10dd0b979e089d34b30341b19691da15623114bdff5839` |
| `rapid-bus-kl` | `b9a3b7ae0e488dac2ccb4e45d01db8ead8fafab1ff006ce207f9eabc00f1fbcc` |
