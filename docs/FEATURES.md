# Desktop features for discussion

Open the map, set one destination, see which rentals fit, then inspect one
trip. Start with the current desktop layout. Use this page to agree on
behavior before opening a feature implementation PR.

The [desktop redesign proposal](redesign/README.md) includes the runnable atlas
prototype, a proposed first build, and checks against Malaysian transit feeds.

| Feature | Proposal | Open question |
| --- | --- | --- |
| Destination | Keep the draggable pin and address search. Consider choosing a spot on the map and pasting a Google Maps pin link. | Where should placement mode start? Which kinds of Google Maps links should it accept? |
| Listing pins | Make the pins readable at a useful zoom and keep the sidebar connected to the same results. | Show rent or commute minutes by default? |
| Travel-time limit | Coordinate the existing rental filter and optional map shading around one destination. | Use one shared time limit or keep the current controls independent? |
| Rental details | Keep rent and the walk, wait, transit and transfer breakdown available when a pin is selected. | Which details should appear before opening the full listing? |
| Covered walks | Show mapped shelter in the same map. Trial a small area with documented paths, such as KLCC. | Should the control show the layer in place or move the map to the pilot area? How should unknown coverage appear? |

For routing, start with the same commute engine and measure how it responds to
destination changes. We can separately compare it with an independently built
timetable-based pilot, using trips from rental locations **to** the pinned
destination. Use representative walks, transfers and feeder-bus trips before
making an accuracy claim. See the [Singapore Travel Time Map](https://www.traveltime.sg/)
for the precomputation reference.
