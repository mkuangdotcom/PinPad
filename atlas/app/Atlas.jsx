"use client";
import dynamic from "next/dynamic";
import Image from "next/image";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  defaults,
  initialDestination,
  isBusRide,
  loadAtlas,
  MAX_TRAVEL_TIME,
  matchingHomes,
  minutes,
  money,
  routeHomes,
  walkLimit,
} from "../lib/model";
import { AREA_COLORS } from "../../lib/travelTime";
import { DEFAULT_OFFICE } from "../../lib/office";
import { inArea } from "../lib/bounds";
import { Icon } from "./Icon";
import { LineOptions } from "./LineOptions";
import { RentalFilters } from "./RentalFilters";
import { Modal } from "./Modal";
import { accessMinutes, accessTitle, Photo, TripPreview, TripSheet } from "./RentalDetails";
import { SearchDialog } from "./SearchDialog";

const MIN_TRAVEL_TIME = 15;
const TRAVEL_TIME_SPAN = MAX_TRAVEL_TIME - MIN_TRAVEL_TIME;
const areaGradient = `linear-gradient(to right, ${AREA_COLORS.green}, ${AREA_COLORS.amber}, ${AREA_COLORS.red}, ${AREA_COLORS.deepRed})`;

const AtlasMap = dynamic(() => import("./AtlasMap"), {
  ssr: false,
  loading: () => <section id="map" aria-label="Loading Kuala Lumpur map" />,
});
function Brand() {
  return (
    <div className="identity">
      <Image src="/mark.svg" width={36} height={36} alt="" />
      <strong>
        Stay<span>KL</span>
      </strong>
    </div>
  );
}

export default function Atlas({ homes, cutoff }) {
  const [data, setData] = useState(null),
    [error, setError] = useState(false),
    [attempt, setAttempt] = useState(0);
  const [filters, setFilters] = useState(defaults),
    [limit, setLimit] = useState(30),
    [sort, setSort] = useState("featured");
  const [destination, setDestination] = useState(initialDestination),
    [selectedId, setSelected] = useState(null);
  const [sheet, setSheet] = useState(false),
    [accessOnly, setAccessOnly] = useState(false),
    [modal, setModal] = useState("");
  const [showArea, setShowArea] = useState(true);
  const [picking, setPicking] = useState(false);
  const limitSlider = useRef(null);
  useEffect(() => {
    const controller = new AbortController();
    loadAtlas(homes, controller.signal)
      .then((next) => {
        if (controller.signal.aborted) return;
        const query = new URLSearchParams(location.search);
        if (query.get("place") === "bandar-utama")
          setDestination({ ...DEFAULT_OFFICE, name: "Bandar Utama · First Avenue" });
        const requestedLimit = Number(query.get("limit"));
        if (Number.isInteger(requestedLimit) && requestedLimit >= MIN_TRAVEL_TIME && requestedLimit <= MAX_TRAVEL_TIME)
          setLimit(requestedLimit);
        if (next.lines.has(query.get("line")))
          setFilters({ ...defaults, line: query.get("line") });
        if (query.get("search") === "1") setModal("search");
        setData(next);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [homes, attempt]);
  useEffect(() => {
    const key = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k" && data) {
        e.preventDefault();
        setPicking(false);
        setModal("search");
      }
      if (e.key === "Escape") setPicking(false);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [data]);
  const routing = useMemo(
    () => (data ? routeHomes(data, homes, destination) : null),
    [data, homes, destination],
  );
  const eligible = useMemo(
    () => (data ? matchingHomes(data, routing, homes, filters, MAX_TRAVEL_TIME) : []),
    [data, routing, homes, filters],
  );
  const results = useMemo(
    () => eligible.filter(({ trip }) => trip.totalMin <= limit),
    [eligible, limit],
  );
  const sorted = useMemo(
    () =>
      sort === "featured"
        ? results
        : [...results].sort((a, b) =>
            sort === "price"
              ? a.home.price - b.home.price
              : a.trip.totalMin - b.trip.totalMin,
          ),
    [results, sort],
  );
  const selected = results.find((r) => r.home.id === selectedId);
  const travelProgress = (limit - MIN_TRAVEL_TIME) / TRAVEL_TIME_SPAN;
  const travelBars = useMemo(() => {
    const counts = Array(TRAVEL_TIME_SPAN + 1).fill(0);
    for (const { trip } of eligible) {
      // Use the first whole-minute limit that admits the trip.
      const minute = Math.max(MIN_TRAVEL_TIME, Math.ceil(trip.totalMin));
      counts[minute - MIN_TRAVEL_TIME]++;
    }
    const peak = Math.max(1, ...counts);
    return counts.flatMap((count, index) => {
      if (!count) return [];
      const minute = MIN_TRAVEL_TIME + index;
      const range = index === 0 ? `up to ${minute}` : `over ${minute - 1} through ${minute}`;
      return [{
        minute,
        count,
        description: `${count} ${count === 1 ? "rental" : "rentals"} · ${range} min`,
        position: `${(index / TRAVEL_TIME_SPAN) * 100}%`,
        height: `${(count / peak) * 100}%`,
      }];
    });
  }, [eligible]);
  const nextLimit = travelBars[0]?.minute;
  const canAdjustFilters =
    nextLimit === undefined &&
    routing &&
    [...routing.trips.values()].some((trip) => trip && trip.totalMin <= MAX_TRAVEL_TIME);
  const centre = useMemo(
    () => [destination.lng, destination.lat],
    [destination],
  );
  function chooseDestination(point) {
    if (!inArea(point)) return;
    setDestination({ name: point.name, lng: point.lng, lat: point.lat });
    setModal("");
    setPicking(false);
    setAccessOnly(false);
  }
  function select(id) {
    setSelected(id);
    setAccessOnly(false);
  }
  function startPick() {
    setPicking(true);
    setModal("");
  }
  function search() {
    setPicking(false);
    setModal("search");
  }
  function chooseLine(line) {
    setFilters((previous) => ({ ...previous, line }));
    setAccessOnly(false);
  }
  function showSheet() {
    if (!selected && results.length) select(sorted[0].home.id);
    setSheet(true);
  }
  const filterCount =
    Number(!!filters.line) +
    Number(filters.min !== null || filters.max !== null) +
    Number(!!filters.type) +
    Number(filters.walk !== null) +
    Number(!filters.line && filters.mode === "mrt");
  return (
    <>
      <header className="bar">
        <Brand />
        <span className="city">
          <Icon name="globe" />
          Kuala Lumpur
        </span>
        <nav className="views" aria-label="Atlas views">
          <button
            aria-pressed={!sheet || !selected}
            onClick={() => {
              setSheet(false);
              setAccessOnly(false);
            }}
          >
            <Icon name="map" />
            Rental atlas
          </button>
          <button
            aria-pressed={sheet && !!selected}
            disabled={!results.length}
            onClick={showSheet}
          >
            <Icon name="route" />
            Trip sheet
          </button>
        </nav>
        <button className="sample" onClick={() => setModal("data")}>
          <b />
          Map data <Icon name="info" />
        </button>
      </header>
      <main>
        <aside id="sidebar" aria-label="Rental browser">
          {sheet && selected ? (
            <TripSheet
              data={data}
              result={selected}
              destination={destination}
              accessOnly={accessOnly}
              onAccess={() => setAccessOnly(!accessOnly)}
              onBrowse={() => {
                setSheet(false);
                setAccessOnly(false);
              }}
              onSearch={search}
            />
          ) : (
            <div id="browse">
              <section className="setup">
                <h1>Your commute</h1>
                <button className="where" onClick={search} disabled={!data}>
                  <span className="destTarget" aria-hidden>
                    <Icon name="pin" />
                  </span>
                  <span>
                    <small>COMMUTE TO</small>
                    <strong id="destName">{destination.name}</strong>
                  </span>
                  <span className="destShortcut" aria-hidden>
                    ⌘ K
                  </span>
                </button>
                <div className="destActions">
                  <button disabled={!data} onClick={startPick}>
                    <Icon name="cross" />
                    Pick on map
                  </button>
                  <b>·</b>
                  <button disabled={!data} onClick={search}>
                    <Icon name="search" />
                    Search or paste
                  </button>
                </div>
                <div className="timeHead">
                  <label htmlFor="limit">Commute limit</label>
                  <output htmlFor="limit" aria-hidden="true">
                    {limit} min
                  </output>
                </div>
                <div
                  className="timeControl"
                  style={{ "--minute-intervals": TRAVEL_TIME_SPAN }}
                >
                  <div
                    className="timeHistogram"
                    role="img"
                    aria-label="Matching rentals by travel time"
                    aria-hidden={!travelBars.length}
                    aria-describedby={travelBars.length ? "travelCounts" : undefined}
                    tabIndex={travelBars.length ? 0 : undefined}
                  >
                    {travelBars.map(({ minute, description, position, height }) => (
                      <span
                        key={minute}
                        className={minute <= limit ? "inRange" : undefined}
                        title={description}
                        style={{ left: position, height }}
                      />
                    ))}
                  </div>
                  {travelBars.length > 0 && (
                    <>
                      <div className="timeHistogramDetails" aria-hidden="true">
                        <strong>Rentals added by minute</strong>
                        <div className="timeHistogramCounts">
                          {travelBars.map(({ minute, count }) => (
                            <span key={minute}>
                              {minute === MIN_TRAVEL_TIME ? `≤${minute}` : minute} min
                              <b>{count}</b>
                            </span>
                          ))}
                        </div>
                      </div>
                      <p id="travelCounts" className="sr">
                        {travelBars.map(({ description }) => description).join(". ")}
                      </p>
                    </>
                  )}
                  <div className="timeSlider" style={{
                    "--progress": `${travelProgress * 100}%`,
                    "--area-gradient": showArea ? areaGradient : undefined,
                  }}>
                    <input
                      ref={limitSlider}
                      id="limit"
                      type="range"
                      min={MIN_TRAVEL_TIME}
                      max={MAX_TRAVEL_TIME}
                      step={1}
                      value={limit}
                      aria-valuetext={`${limit} minutes`}
                      onChange={(event) => setLimit(event.target.valueAsNumber)}
                    />
                  </div>
                  <div className="timeBounds" aria-hidden="true">
                    <span>{MIN_TRAVEL_TIME} min</span>
                    <span>{MAX_TRAVEL_TIME} min</span>
                  </div>
                </div>
                <button type="button" className="areaSwitch" role="switch" aria-checked={showArea}
                  onClick={() => setShowArea(value => !value)}>
                  Commute area <span className="switch" aria-hidden="true" />
                </button>
              </section>
              <section className="listHead">
                <div>
                  <h2>Rentals in reach</h2>
                  <span id="count" aria-live="polite">
                    {data ? results.length : "…"}
                  </span>
                </div>
                <button
                  id="filters"
                  disabled={!data}
                  onClick={() => setModal("filters")}
                >
                  <Icon name="sliders" />
                  Filters{" "}
                  {filterCount > 0 && <b id="filterCount">{filterCount}</b>}
                </button>
              </section>
              {data && (
                <>
                  <div className="listSummary">
                    <label className="quickLine">
                      <Icon name="train" />
                      <select
                        aria-label="Filter rentals by transit line"
                        value={filters.line}
                        onChange={(e) => chooseLine(e.target.value)}
                      >
                        <LineOptions lines={data.network.lines} />
                      </select>
                      <Icon name="down" />
                    </label>
                    <label className="sort">
                      <Icon name="sort" />
                      <select
                        aria-label="Sort rentals"
                        value={sort}
                        onChange={(e) => setSort(e.target.value)}
                      >
                        <option value="featured">Featured</option>
                        <option value="time">Fastest</option>
                        <option value="price">Lowest rent</option>
                      </select>
                      <Icon name="down" />
                    </label>
                  </div>
                  {(filters.line || filters.mode === "mrt") && (
                    <p id="resultScope">
                      {filters.line
                        ? `Up to ${walkLimit(filters)} min on foot to a stop on this line.`
                        : "Showing walks to MRT stations."}
                    </p>
                  )}
                </>
              )}
              <div id="rows" className="rows" aria-label="Matching rentals">
                {sorted.map(({ home, trip, access }) => (
                  <button
                    key={home.id}
                    className={
                      "row " + (selectedId === home.id ? "chosen" : "")
                    }
                    aria-pressed={selectedId === home.id}
                    onClick={() => select(home.id)}
                  >
                    <Photo home={home} />
                    <span className="rowBody">
                      <strong className="rowTitle">{home.name}</strong>
                      <span className="rowArea">
                        {home.area} · {home.type}
                      </span>
                      {access && (
                        <span className="rowStation">
                          <Icon name="walk" />
                          {accessMinutes(access)} to {accessTitle(access)}
                          {access.entranceUnverified && " · Entrance unverified"}
                        </span>
                      )}
                      <span className="rowMeta">
                        <span className="rowRent">
                          {money(home.price)} <small>/ mo</small>
                        </span>
                        <span className="rowTime">
                          <Icon
                            name={
                              trip.boardStationId
                                ? isBusRide(
                                    data.lines.get(
                                      data.graph.nodes[trip.boardStationId]
                                        .route,
                                    ),
                                  )
                                  ? "bus"
                                  : "train"
                                : "walk"
                            }
                          />
                          {minutes(trip.totalMin)} min
                        </span>
                      </span>
                    </span>
                  </button>
                ))}
                {data && !results.length && (
                  <div className="empty">
                    <strong>No rentals in reach</strong>
                    {nextLimit === undefined ? (
                      <button
                        type="button"
                        onClick={canAdjustFilters ? () => setModal("filters") : search}
                      >
                        {canAdjustFilters ? "Adjust filters" : "Change destination"}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setLimit(nextLimit);
                          limitSlider.current?.focus();
                        }}
                      >
                        Show homes within {nextLimit} min
                      </button>
                    )}
                  </div>
                )}
                {!data && (
                  <p role="status">
                    {error
                      ? "Could not load atlas data."
                      : "Loading the transit network…"}{" "}
                    {error && (
                      <button
                        onClick={() => {
                          setError(false);
                          setAttempt(attempt + 1);
                        }}
                      >
                        Retry
                      </button>
                    )}
                  </p>
                )}
              </div>
            </div>
          )}
        </aside>
        {data ? (
          <AtlasMap
            showArea={showArea}
            limit={limit}
            data={data}
            routing={routing}
            matches={results}
            selected={selected}
            destination={destination}
            filters={filters}
            accessOnly={sheet && accessOnly}
            picking={picking}
            onPick={chooseDestination}
            onCancelPick={() => setPicking(false)}
            onSearch={search}
            onSelect={select}
            onLine={chooseLine}
          >
            {selected && !sheet && (
              <TripPreview
                result={selected}
                lines={data.lines}
                onTrip={showSheet}
                onClose={() => select(null)}
              />
            )}
          </AtlasMap>
        ) : (
          <section id="map" aria-label="Loading rental map" />
        )}
      </main>
      {modal === "search" && data && (
        <SearchDialog
          network={data.network}
          centre={centre}
          onSelect={chooseDestination}
          onPick={startPick}
          onClose={() => setModal("")}
        />
      )}
      {modal === "filters" && data && (
        <RentalFilters
          filters={filters}
          lines={data.network.lines}
          types={[...new Set(homes.map((h) => h.type))]}
          count={(f) => matchingHomes(data, routing, homes, f, limit).length}
          onApply={(f) => {
            setFilters(f);
            setModal("");
            setAccessOnly(false);
          }}
          onClose={() => setModal("")}
        />
      )}
      {modal === "data" && (
        <Modal
          id="sampleDialog"
          titleId="dataTitle"
          onClose={() => setModal("")}
        >
          <div className="dlgHead">
            <h2 id="dataTitle">About this map</h2>
            <button
              aria-label="Close map data"
              className="iconButton"
              onClick={() => setModal("")}
            >
              <Icon name="x" />
            </button>
          </div>
          <p>
            <strong>Sample rentals.</strong> The 16 homes, rents and interior
            photographs are illustrative. Fixture snapshot dated {cutoff} (MYT).
          </p>
          <p>
            <strong>Transit estimates.</strong>{" "}
            {data?.network.provenance?.serviceDate && (
              <>Prasarana service date {data.network.provenance.serviceDate} (MYT). </>
            )}
            Journeys use representative rides and estimated waits. Dashed
            transit segments connect stops where the route shape is uncertain.
          </p>
          <p>
            <strong>Commute area.</strong> The light shading shows where the estimated
            journey fits your limit. Green marks shorter trips, through yellow to red
            for longer trips. Each rental uses its own starting walk.
          </p>
          <p>
            <strong>Walking.</strong> Station access uses routed footpaths where
            available. Destination walks use a distance estimate. Covered Walks
            illustrates selected KLCC segments. Shelter elsewhere is unknown.
          </p>
          <p>
            <a href="/credits.html">Map, transit and asset credits</a>
          </p>
        </Modal>
      )}
    </>
  );
}
