# Decisions

Record agreed changes to product direction, data, or deployment here. Keep
open questions in [FEATURES.md](FEATURES.md).

## 001. Start with the desktop map

**Accepted · 8 December 2026**

Open directly to the existing 2D map. Keep one active commute destination and
the existing rental sidebar. Prioritize responsive desktop map interactions,
especially moving the pin and updating the results. Mobile work can follow.
Consider an optional 3D view once the 2D map is fast.

## 002. Show covered walks within the map

**Accepted direction · 8 December 2026**

Place the Covered Walks control alongside the map controls. Discuss the pilot
area, data reliability and how to show unknown coverage before implementation.

## 003. Launch an account-free map with a dated snapshot

**Accepted direction · 8 December 2026**

Keep the public map account-free. When deployment is approved, run one final
refresh for sources cleared for public reuse and publish a fixed, reviewed
snapshot. Show the actual data cutoff in the map and README in Malaysia time.
Use fictional listings if release data is unavailable. Keep private contact
details and original listing media out of the public snapshot.

After the final refresh, disable the scraper workflow upstream. Keep the
scraper and its manual workflow in the repo so copies can use their own
credentials and storage. Treat hosting and code licensing as separate decisions.
