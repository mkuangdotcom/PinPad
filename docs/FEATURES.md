# Desktop features for discussion

Open the map, set one destination, see which rentals fit, then inspect one
trip. Agreed behaviour is recorded in [the decision log](DECISIONS.md),
including decision 004 for the destination, pins, travel-time limits, rental
details and covered walks. Use this page for questions that are still open
before opening a feature implementation PR.

| Feature | Proposal | Open question |
| --- | --- | --- |
| Covered walks | Keep sample shelter off the map. | Shade and rain routing stay out of the map until real coverage data exists. |
| Routing accuracy | Compare estimated commutes with measured trips from rental locations **to** the pinned destination, including walks, transfers and feeder buses. | Which journeys should be measured before making an accuracy claim? |

See the [Singapore Travel Time Map](https://www.traveltime.sg/) for the
precomputation reference.
