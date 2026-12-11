# BeLive CoLiving

The local atlas can include currently available private-market rooms and studios at Neu Suites near Jelatek LRT, Platinum Splendor in Semarak and Astoria Ampang. The importer reads BeLive's room cards and structured building coordinates. Pins identify the published building location. Each price is the advertised starting amount per month, including charges. The rent can vary with the tenancy term. [Neu Suites](https://www.belive.asia/our-rooms/malaysia/neu-suites), [Platinum Splendor](https://www.belive.asia/our-rooms/semarak/platinum-splendor), [Astoria Ampang](https://www.belive.asia/our-rooms/ampang/astoria-ampang), [Tenancy terms](https://tms.spacify.asia/terms-and-conditions)

Refresh the local snapshot from the repository root.

```sh
npm run rentals:belive
```

The command reads public building pages with ordinary GET requests at least 1.6 seconds apart. Availability comes from the publisher's “Available now” label. The snapshot includes the time of the check and the original per-room link. It includes the room card’s photo URLs, or a labelled property photo from the building data when the card has none. The local browser loads the images from the publisher’s CDN. The command logs the count and timestamp. A failed request or unrecognized page preserves the previous local file. [Publisher crawler instructions](https://www.belive.asia/robots.txt)

On 12 December 2026 (Malaysia time), Neu Suites exposed per-room booking anchors directly in HTML. Platinum Splendor and Astoria Ampang exposed room-picker buttons. Opening those public pickers showed per-room links with each room's price and availability. The importer reads the same picker choices from the Next.js data delivered with the public page and matches them to the visible room card. It uses complete publisher-provided links and skips future move-in dates. The refresh uses only the three building pages. [Neu Suites room cards](https://www.belive.asia/our-rooms/malaysia/neu-suites#rooms), [Platinum Splendor room picker](https://www.belive.asia/our-rooms/semarak/platinum-splendor#rooms), [Astoria Ampang room picker](https://www.belive.asia/our-rooms/ampang/astoria-ampang#rooms)
