# BeLive CoLiving

The local atlas can include currently available private-market rooms and studios at Neu Suites near Jelatek LRT. The importer reads BeLive's room cards and structured building coordinates, then keeps offers with a direct public booking link. Pins identify the published building location. Each price is the advertised starting amount per month, including charges. The actual rent can vary with the tenancy term. [Neu Suites room listings](https://www.belive.asia/our-rooms/malaysia/neu-suites), [Tenancy terms](https://tms.spacify.asia/terms-and-conditions)

Refresh the local snapshot from the repository root.

```sh
node --import tsx scripts/rental-sources/belive.mts --output .data/rental-sources/belive.json
```

The command reads public building pages with ordinary GET requests at least 1.6 seconds apart. Availability comes from the publisher's “Available now” label. The snapshot includes the time of the check and the original per-room link. It contains factual rental and map fields only. The command logs the count and timestamp. A failed request or unrecognized page preserves the previous local file. [Publisher crawler instructions](https://www.belive.asia/robots.txt)
