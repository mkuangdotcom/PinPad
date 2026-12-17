<p align="center"><img src="docs/images/header.jpg" alt="Pinpad: find a Kuala Lumpur rental by the commute, not just the rent. Rentals on one map with the walk to the station and the door-to-door trip by rail and bus."></p>

Pinpad is a rental finder for Kuala Lumpur. It puts rentals from several Malaysian publishers on one map, measures the walk from each home to the nearest station, and estimates the door-to-door trip by rail and bus to the place you commute to. [Open the map](https://pinpad-kl.pages.dev). A private tracker in the same repository adds a login, a shortlist and outreach notes.

[Data snapshot](#data-snapshot) · [Try it](#try-it) · [How it works](#how-it-works) · [Run locally](#run-locally) · [Private tracker](#private-tracker)

![Sample rentals filtered to a 45-minute commute to Bandar Utama · First Avenue, with the 60-minute commute area shaded. Bayu Apartment is selected: 35 minutes door to door, and a street walk drawn to Bukit Bintang MRT Entrance A.](docs/images/map.jpg)

## Why it matters

Rental sites sort by rent and neighbourhood. In Kuala Lumpur the daily trip often matters more. Two rooms in the same area can be a 4-minute walk or a 20-minute walk from the train. Pinpad starts from your destination, keeps only the rentals that fit your commute, and shows the walk, waits and rides behind each estimate.

A walk estimate is only as good as the pin. Pinpad draws a station walk only when the publisher places the listing at its building. Area-level pins stay out of the commute map. See [decision 005](docs/DECISIONS.md#005-station-walks-need-a-trusted-pin).

## Data snapshot

**Last scraped 17 December 2026, 1:00 PM (MYT).** Pinpad opens on this dated snapshot, saved in [`atlas/data/listings-snapshot.json`](atlas/data/listings-snapshot.json). Open **Map data** for that time and for each publisher's count. Each listing links to the original ad. The snapshot leaves out contact details. Check the original ad for availability.

| Source | In the snapshot | Location used for the commute |
| --- | --- | --- |
| [Roomz](https://roomz.asia/my/locations) | 197 rooms and whole units in six rail-side areas | Publisher pin at the named building |
| [BeLive](https://www.belive.asia/our-rooms/near/near-klcc) | 8 co-living rooms | Building pin |
| [MPSepang](https://epharta.mpsepang.gov.my/home/advertisement_premis) | 3 council flats with minimum monthly bids | Development pin |
| [DBKL](https://archive.data.gov.my/data/ms_MY/dataset/ppr-pa-sewa-jual) | 4 housing programmes, checked 12 December 2026 (MYT) | Development pin |
| [SpeedHome](https://speedhome.com/rent/kuala-lumpur) | 141 rooms and units in Kuala Lumpur and Petaling Jaya | Publisher pin |
| [Mudah](https://www.mudah.my/kuala-lumpur/rooms-for-rent) | 311 rooms and apartments in Kuala Lumpur and Selangor | Approximate neighbourhood pin · no station walk |
| [iBilik](https://www.ibilik.com/locations/malaysia/kuala-lumpur/room-rentals) | 431 rooms across 14 rail-side areas. This refresh had no street address on any ad | Area pin · no station walk |

## Try it

From a fresh clone, install Node.js 22 or newer and run:

```sh
npm run demo
```

Open the URL printed in the terminal. The first run installs the locked dependencies and Chromium, refreshes the listings into the ignored `.data/` folder and starts the map. The local view opens on that refresh as **Local refresh**. Choose **Rental listings** for the committed snapshot. No API keys or database are needed.

1. **Set your destination.** Search for an address, choose **Pick on map**, or paste a Google Maps link, including a short `maps.app.goo.gl` link.
2. **Filter by commute.** Drag **Commute time** to keep rentals within that many minutes door to door. Turn on **Commute area** and set **Area within** to shade the places you can reach. Drag the line above **Rentals in reach** to give the list more room. The menu at the top left hides the sidebar.
3. **Compare rentals.** Pins show the rent. Select a pin for the total commute and the walk to the nearest station. The walking icon draws that street route. Choose it again to hide the route and show the full commute.
4. **Read the trip.** **View trip** lists every walk, wait and ride. **Browse all** opens the full list on its own page, with minimum rent, maximum rent, type and sort, and **Back to map**.
5. **Check the data.** Open **Map data** for each publisher's count and scrape time. Choose **Sample rentals** for fictional homes that need no network. Turn on **3D** to tilt the city. Building shapes cover central Kuala Lumpur.

![3D buildings on, tilted over central Kuala Lumpur toward the Petronas Twin Towers. The commute is 30 minutes, the area shading follows the rail lines, and the sample rental list stays in the sidebar.](docs/images/map-3d.jpg)

![The trip for the fictional Bayu Apartment: a 4-minute street walk to Bukit Bintang MRT Entrance A, the MRT Kajang Line to Bandar Utama, and 35 minutes door to door. The same route is drawn on the map.](docs/images/trip.jpg)

*Screenshots use the fictional sample rentals.*

## How it works

```mermaid
flowchart LR
    P["Publisher sites<br/>Roomz · BeLive · MPSepang · SpeedHome · Mudah · iBilik"] --> R["Readers<br/>scripts/rental-sources"]
    R --> L[".data/rental-sources<br/>local refresh"]
    L --> S["npm run rentals:snapshot"]
    S --> J["atlas/data/listings-snapshot.json<br/>committed and dated"]
    G["Prasarana GTFS<br/>rail · BRT · feeder · city bus"] --> N["atlas/public/assets/network.json"]
    J --> M["Pinpad static map<br/>Next.js + MapLibre"]
    N --> M
    M --> C["Commute engine<br/>lib/railGraph.ts"]
```

- **Readers.** Each publisher has a reader that keeps the monthly rent, the original link and the publisher's location. Requests are paced at about one every 1.6 seconds, and ads read in the last 20 hours are reused. Roomz ads without a linked building, or sitting on a known geocoder fallback, are skipped. [Readers](scripts/rental-sources) · [Source survey](docs/data/malaysia-rental-platforms.md)
- **Commute engine.** The map routes from every rental to your destination in one search over the rail, BRT, feeder and city-bus network for a recorded service date. It adds walks to stops, estimated waits and transfers. Where a station has mapped entrances, the walking route ends at the entrance. [Engine](lib/railGraph.ts) · [Atlas details](atlas/README.md)
- **Snapshot.** `npm run rentals:snapshot` validates every record, keeps publisher photos, removes phone-like text, and writes one dated file. The static build reads it, so the published map needs no server or database.

The map is a Next.js static export with MapLibre and OpenFreeMap tiles. Cloudflare Pages hosts it from `atlas/out` (`npm run atlas:deploy`).

## Run locally

Use Node.js 22 or newer. `npm run demo` covers the usual case. For the individual steps:

```sh
npm ci
npx playwright install --only-shell chromium
npm run rentals:refresh     # Roomz, BeLive, MPSepang, SpeedHome, Mudah and iBilik into .data/
npm run rentals:snapshot    # publish atlas/data/listings-snapshot.json
npm run atlas:build
npm run atlas:local-rentals # http://127.0.0.1:4181
```

| To try | What to set up |
| --- | --- |
| One source only | `npm run rentals:roomz`, `rentals:belive`, `rentals:sepang`, `rentals:speedhome`, `rentals:mudah` or `rentals:ibilik` |
| SpeedHome or Mudah on Linux | Run `npx playwright install-deps chromium` once. Both need Chromium. SpeedHome refuses most cloud and CI networks |
| A different transit date | `npm run atlas:rebuild-network -- --service-date YYYY-MM-DD`. [Steps](atlas/README.md#rebuild-the-transit-network) |
| The private tracker | `npm run dev` on port 3000. [Private tracker](docs/private-tracker.md) |

### Run the checks

```sh
npm run rentals:test        # publisher readers and the snapshot
npm run scrape:test         # private tracker scraper and storage
npm run atlas:build && npm run atlas:test   # routing tests and a Chromium walkthrough
npx tsc --noEmit
```

## Private tracker

The root Next.js app is a password-protected workspace for shortlisting and outreach. It adds a login, WhatsApp notes, a `/tracker` pipeline and manual listings. It stores data in Supabase when configured, or in the ignored `.data/` folder. Run `npm run scrape` to refresh it. [Setup and commands](docs/private-tracker.md) · [How to use it](HOWTO.md)

## Project links and credits

- **Source.** [Pinpad map](atlas) · [Commute engine](lib/railGraph.ts) · [Publisher readers](scripts/rental-sources) · [Private tracker scraper](scripts/scrape.ts)
- **Decisions and research.** [Decision log](docs/DECISIONS.md) · [Open questions](docs/FEATURES.md) · [Malaysian rental source survey](docs/data/malaysia-rental-platforms.md) · [Contributing](CONTRIBUTING.md)
- **Transit and maps.** Prasarana Malaysia and Rapid KL GTFS through data.gov.my under CC BY 4.0. Map tiles, places and walking paths © OpenStreetMap contributors under the ODbL, through OpenFreeMap, OpenMapTiles and FOSSGIS OSRM. [Map data credits](atlas/public/credits.html)
- **Listings.** Rents, locations and links come from each publisher's public pages, and every listing links back to its original ad. The DBKL catalogue is published under Creative Commons Attribution. Sample rentals are fictional, with illustrative photographs from Unsplash.
- **Built by** M. K. Foo ([@mkuangdotcom](https://github.com/mkuangdotcom)).

## License

Project code is under the [MIT License](LICENSE) (© 2026 M. K. Foo, mkuangdotcom). Listing content belongs to its publishers.
