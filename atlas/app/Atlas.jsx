"use client";
import dynamic from "next/dynamic";
import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  defaults,
  initialDestination,
  loadAtlas,
  MAX_TRAVEL_TIME,
  matchingHomes,
  minutes,
  routeHomes,
  walkLimit,
} from "../lib/model";
import { malaysiaDay } from "../lib/rental-sources.mjs";
import { AREA_COLORS } from "../../lib/travelTime";
import { DEFAULT_OFFICE } from "../../lib/office";
import { inArea } from "../lib/bounds.mjs";
import { Icon } from "./Icon";
import { LineOptions } from "./LineOptions";
import { RentalFilters } from "./RentalFilters";
import { Modal } from "./Modal";
import {
  AllRentals,
  rentalPrice,
  RentalThumbnail,
  SourceCheckDate,
  UpdatedAt,
  TripPreview,
  TripSheet,
  StationWalkToggle,
  WalkSummary,
} from "./RentalDetails";
import { SearchDialog } from "./SearchDialog";

const MIN_TRAVEL_TIME = 15;
const TRAVEL_TIME_SPAN = MAX_TRAVEL_TIME - MIN_TRAVEL_TIME;
const areaGradient = `linear-gradient(to right, ${AREA_COLORS.green}, ${AREA_COLORS.amber}, ${AREA_COLORS.red}, ${AREA_COLORS.deepRed})`;
const councilPortal = "https://epharta.mpsepang.gov.my/home/advertisement_premis";
const beliveInventory = "https://www.belive.asia/our-rooms/near/near-klcc";
const sourceStatuses = {
  available: "Available",
  closed: "No open listings",
  failed: "Refresh failed",
  invalid: "Invalid snapshot",
  missing: "Snapshot missing",
  stale: "Snapshot expired",
};

async function readLocalRentals(signal) {
  if (!["127.0.0.1", "localhost"].includes(location.hostname)) return null;
  try {
    const response = await fetch("/local-rentals.json", { cache: "no-store", signal });
    if (!response.ok || response.status === 204) return null;
    const snapshot = await response.json();
    return snapshot?.schemaVersion === 1 && Array.isArray(snapshot.homes)
      ? snapshot
      : null;
  } catch {
    return null;
  }
}

function openLocalHomes(snapshot, now) {
  if (!snapshot) return [];
  const day = malaysiaDay(new Date(now));
  return snapshot.homes.filter((home) =>
    (!home.closesOn || home.closesOn >= day) &&
    (!home.freshThrough || Date.parse(home.freshThrough) > now),
  );
}

function defaultDataset(hasLocalSnapshot, hasListingSnapshot) {
  return hasLocalSnapshot ? "local" : hasListingSnapshot ? "listings" : "sourced";
}

function queryDataset(query, hasLocalSnapshot, hasListingSnapshot) {
  const name = query.get("dataset");
  if (name === "sample" || name === "sourced") return name;
  if (name === "listings" && hasListingSnapshot) return name;
  return defaultDataset(hasLocalSnapshot, hasListingSnapshot);
}

function localSourceStatus(sources, homes, now) {
  return sources.map((source) => {
    const count = homes.filter(({ source: publisher }) => publisher.name === source.name).length;
    let status = source.status;
    if (source.freshThrough && Date.parse(source.freshThrough) <= now) status = "stale";
    else if (status === "available" && source.count > 0 && count === 0)
      status = source.name === "MPSepang" ? "closed" : "stale";
    return { ...source, count, status };
  });
}

const AtlasMap = dynamic(() => import("./AtlasMap"), {
  ssr: false,
  loading: () => <section id="map" aria-label="Loading Kuala Lumpur map" />,
});
function Brand() {
  return (
    <div className="identity">
      <Image src="/pinpad.svg" width={36} height={36} alt="" />
      <strong>Pinpad</strong>
    </div>
  );
}

export default function Atlas({ sampleHomes, cutoff, sourcedHomes, checkedAt, listingSnapshot }) {
  const [data, setData] = useState(null),
    [error, setError] = useState(false),
    [attempt, setAttempt] = useState(0);
  const [filters, setFilters] = useState(defaults),
    [limit, setLimit] = useState(30),
    [areaLimit, setAreaLimit] = useState(30),
    [sort, setSort] = useState("featured");
  const [destination, setDestination] = useState(initialDestination),
    [selectedId, setSelected] = useState(null);
  const [sheet, setSheet] = useState(false),
    [stationWalk, setStationWalk] = useState(true),
    [sidebarOpen, setSidebarOpen] = useState(true),
    [setupHeight, setSetupHeight] = useState(null),
    [modal, setModal] = useState("");
  const setupPane = useRef(null);
  const [showArea, setShowArea] = useState(true);
  const [picking, setPicking] = useState(false);
  const hasListingSnapshot = listingSnapshot.homes.length > 0;
  const [dataset, setDataset] = useState(defaultDataset(false, hasListingSnapshot));
  const [localSnapshot, setLocalSnapshot] = useState(null);
  const [now, setNow] = useState(0);
  const showingSample = dataset === "sample";
  const showingLocal = dataset === "local";
  const showingSnapshot = dataset === "listings";
  const showingListings = showingLocal || showingSnapshot;
  const datasetLabel = showingListings ? "Rental listings" : "Housing programmes";
  const datasetCheckedAt = showingLocal ? localSnapshot?.checkedAt : showingSnapshot ? listingSnapshot.scrapedAt : checkedAt;
  const localHomes = useMemo(() => openLocalHomes(localSnapshot, now), [localSnapshot, now]);
  // Snapshot records get their own IDs because a local refresh can hold the same
  // listing at a newer position, and the atlas keys station access by ID.
  const listingHomes = useMemo(() => {
    const scraped = new Map(listingSnapshot.sources.map((source) => [source.name, source.checkedAt]));
    return listingSnapshot.homes.map((home) => ({
      ...home, id: "snapshot-" + home.id, checkedAt: scraped.get(home.source.name),
    }));
  }, [listingSnapshot]);
  // The committed snapshot is dated rather than expiring; only closed council bids drop out.
  const snapshotHomes = useMemo(() => openLocalHomes({ homes: listingHomes }, now), [listingHomes, now]);
  const localSources = localSourceStatus(localSnapshot?.sources ?? [], localHomes, now);
  const unavailableSources = localSources.filter(({ status }) => status !== "available" && status !== "closed");
  const homes = showingSample ? sampleHomes : showingLocal ? localHomes : showingSnapshot ? snapshotHomes : sourcedHomes;
  const datasetPicker = useRef(null);
  const limitSlider = useRef(null);
  const selectedRow = useRef(null);
  const browseButton = useRef(null);
  const wasShowingSheet = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    readLocalRentals(controller.signal)
      .then(async (local) => ({
        local,
        next: await loadAtlas([...sampleHomes, ...sourcedHomes, ...listingHomes, ...(local?.homes ?? [])], controller.signal),
      }))
      .then(({ local, next }) => {
        if (controller.signal.aborted) return;
        const query = new URLSearchParams(location.search);
        const loadedAt = Date.now();
        setNow(loadedAt);
        setLocalSnapshot(local);
        setDataset(queryDataset(query, !!local, hasListingSnapshot));
        if (query.get("place") === "bandar-utama")
          setDestination({ ...DEFAULT_OFFICE, name: "Bandar Utama · First Avenue" });
        const minutesParam = (name) => {
          const value = Number(query.get(name));
          return Number.isInteger(value) && value >= MIN_TRAVEL_TIME && value <= MAX_TRAVEL_TIME ? value : null;
        };
        const requestedLimit = minutesParam("limit");
        if (requestedLimit) setLimit(requestedLimit);
        // Older links set one limit for both, so the area starts from it.
        const requestedArea = minutesParam("area") ?? requestedLimit;
        if (requestedArea) setAreaLimit(requestedArea);
        if (next.lines.has(query.get("line")))
          setFilters({ ...defaults, line: query.get("line") });
        if (query.get("search") === "1") setModal("search");
        setData(next);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [sampleHomes, sourcedHomes, listingHomes, hasListingSnapshot, attempt]);
  useEffect(() => {
    if (!localSnapshot) return;
    const updateTime = () => setNow(Date.now());
    const day = malaysiaDay(new Date(now));
    const midnight = Date.parse(`${day}T00:00:00+08:00`) + 86_400_000;
    const freshnessCutoffs = [...localSnapshot.homes, ...(localSnapshot.sources ?? [])]
      .map((record) => Date.parse(record.freshThrough));
    const nextUpdate = Math.min(midnight, ...freshnessCutoffs.filter((cutoff) => cutoff > now));
    const timer = window.setTimeout(updateTime, Math.max(0, nextUpdate - Date.now()));
    window.addEventListener("focus", updateTime);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", updateTime);
    };
  }, [localSnapshot, now]);
  const switchDataset = useCallback((next) => {
    const nextHomes = next === "sample" ? sampleHomes : next === "local" ? localHomes
      : next === "listings" ? snapshotHomes : sourcedHomes;
    setDataset(next);
    setSelected(null);
    setSheet(false);
    setStationWalk(true);
    setModal((current) => current === "allRentals" ? "" : current);
    setFilters((previous) =>
      !previous.type || nextHomes.some(({ type }) => type === previous.type)
        ? previous
        : { ...previous, type: "" },
    );
  }, [sampleHomes, sourcedHomes, localHomes, snapshotHomes]);
  useEffect(() => {
    function onHistory() {
      const next = queryDataset(new URLSearchParams(location.search), !!localSnapshot, hasListingSnapshot);
      if (next !== dataset) switchDataset(next);
    }
    window.addEventListener("popstate", onHistory);
    return () => window.removeEventListener("popstate", onHistory);
  }, [dataset, localSnapshot, hasListingSnapshot, switchDataset]);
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
    () => eligible.filter(({ trip }) => !trip || trip.totalMin <= limit),
    [eligible, limit],
  );
  const sorted = useMemo(
    () =>
      sort === "featured"
        ? results
        : [...results].sort((a, b) =>
            sort === "price"
              ? a.home.price - b.home.price
              : (a.trip?.totalMin ?? Infinity) - (b.trip?.totalMin ?? Infinity),
          ),
    [results, sort],
  );
  const selected = results.find((r) => r.home.id === selectedId);
  if (sheet && (!selected || !selected.trip)) setSheet(false);
  const showingSheet = sheet && !!selected?.trip;
  useEffect(() => {
    if (showingSheet) browseButton.current?.focus();
    else if (wasShowingSheet.current && document.activeElement !== datasetPicker.current)
      (selectedRow.current ?? limitSlider.current)?.focus();
    wasShowingSheet.current = showingSheet;
  }, [showingSheet]);

  const travelProgress = (limit - MIN_TRAVEL_TIME) / TRAVEL_TIME_SPAN;
  const travelBars = useMemo(() => {
    const counts = Array(TRAVEL_TIME_SPAN + 1).fill(0);
    for (const { trip } of eligible) {
      if (!trip) continue;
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
    setStationWalk(true);
  }
  function select(id) {
    setSelected(id);
    setStationWalk(true);
  }
  function toggleStationWalk(id) {
    if (id !== selectedId) {
      setSelected(id);
      setStationWalk(true);
      return;
    }
    setStationWalk((on) => !on);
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
  }
  function showSheet(id) {
    select(id);
    setPicking(false);
    setSheet(true);
  }
  function dragSetup(event) {
    if (event.button !== 0) return;
    const setup = setupPane.current;
    if (!setup) return;
    const startY = event.clientY;
    const start = setup.getBoundingClientRect().height;
    const max = setup.scrollHeight;
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    function move(nextEvent) {
      const next = start + (nextEvent.clientY - startY);
      setSetupHeight(Math.max(0, Math.min(max, next)));
    }
    function end() {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
    }
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  }
  function nudgeSetup(event) {
    const setup = setupPane.current;
    if (!setup) return;
    const current = setup.getBoundingClientRect().height;
    const max = setup.scrollHeight;
    const step = event.shiftKey ? 80 : 28;
    if (event.key === "ArrowUp") setSetupHeight(Math.max(0, current - step));
    else if (event.key === "ArrowDown") setSetupHeight(Math.min(max, current + step));
    else if (event.key === "Home") setSetupHeight(0);
    else if (event.key === "End") setSetupHeight(max);
    else return;
    event.preventDefault();
  }
  function chooseDataset(next) {
    const url = new URL(location.href);
    if (!localSnapshot && next === defaultDataset(false, hasListingSnapshot)) url.searchParams.delete("dataset");
    else url.searchParams.set("dataset", next);
    history.pushState(null, "", url);
    switchDataset(next);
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
        <button
          type="button"
          className="sidebarToggle"
          aria-expanded={sidebarOpen}
          aria-controls="sidebar"
          aria-label={sidebarOpen ? "Hide sidebar" : "Show sidebar"}
          onClick={() => setSidebarOpen((open) => !open)}
        >
          <Icon name="menu" />
        </button>
        <Brand />
        <span className="city">
          <Icon name="globe" />
          Kuala Lumpur
        </span>
        <select
          ref={datasetPicker}
          className="rentalDataset"
          aria-label="Rental dataset"
          disabled={!data}
          value={dataset}
          onChange={(event) => chooseDataset(event.target.value)}
        >
          {hasListingSnapshot && <option value="listings">Rental listings</option>}
          {localSnapshot && <option value="local">Local refresh</option>}
          <option value="sourced">Housing programmes</option>
          <option value="sample">Sample rentals</option>
        </select>
        <button className="sample" onClick={() => setModal("data")}>
          {showingSample && <b />}
          Map data <Icon name="info" />
        </button>
      </header>
      <main>
        <aside id="sidebar" aria-label="Rental browser" hidden={!sidebarOpen}>
          {showingSheet ? (
            <TripSheet
              data={data}
              result={selected}
              checkedAt={datasetCheckedAt}
              destination={destination}
              stationWalk={stationWalk}
              browseButton={browseButton}
              onStationWalk={() => setStationWalk((on) => !on)}
              onBrowse={() => setSheet(false)}
              onSearch={search}
            />
          ) : (
            <div id="browse">
              <section
                className="setup"
                ref={setupPane}
                style={setupHeight === null ? undefined : { height: setupHeight }}
                inert={setupHeight === 0 ? true : undefined}
              >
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
                  <button
                    disabled={!data}
                    aria-label="Pick on map"
                    title="Pick on map"
                    aria-pressed={picking}
                    onClick={picking ? () => setPicking(false) : startPick}
                  >
                    <Icon name="cross" />
                  </button>
                  <button
                    disabled={!data}
                    aria-label="Search or paste"
                    title="Search or paste"
                    onClick={search}
                  >
                    <Icon name="search" />
                  </button>
                </div>
                <div className="timeHead">
                  <label htmlFor="limit">Commute time</label>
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
                  <div className="timeSlider" style={{ "--progress": `${travelProgress * 100}%` }}>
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
                {showArea && (
                  <div className="areaLimit">
                    <div className="timeHead">
                      <label htmlFor="area-limit">Area within</label>
                      <output htmlFor="area-limit" aria-hidden="true">
                        {areaLimit} min
                      </output>
                    </div>
                    <div className="timeControl">
                      <div className="timeSlider" style={{ "--area-gradient": areaGradient }}>
                        <input
                          id="area-limit"
                          type="range"
                          min={MIN_TRAVEL_TIME}
                          max={MAX_TRAVEL_TIME}
                          step={1}
                          value={areaLimit}
                          aria-valuetext={`${areaLimit} minutes`}
                          onChange={(event) => setAreaLimit(event.target.valueAsNumber)}
                        />
                      </div>
                      <div className="timeBounds" aria-hidden="true">
                        <span>{MIN_TRAVEL_TIME} min</span>
                        <span>{MAX_TRAVEL_TIME} min</span>
                      </div>
                    </div>
                  </div>
                )}
              </section>
              <div
                className="browseSplit"
                role="separator"
                aria-orientation="horizontal"
                aria-label="Adjust space for rentals"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={setupHeight === null ? 100 : setupHeight === 0 ? 0 : 50}
                tabIndex={0}
                onPointerDown={dragSetup}
                onKeyDown={nudgeSetup}
              />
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
                    {!showingSample && homes.length > 0 && (
                      <button className="browseAll" onClick={() => setModal("allRentals")}>
                        Browse all {homes.length}
                      </button>
                    )}
                    {showingLocal && unavailableSources.length > 0 && (
                      <p className="localSourceSummary" role="status">
                        {unavailableSources.map(({ name, status }) => name + " " + sourceStatuses[status].toLowerCase()).join(" · ")}
                        {" · "}{homes.length} {homes.length === 1 ? "listing" : "listings"} in this feed
                      </p>
                    )}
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
                {sorted.map(({ home, trip, access }) => {
                  return (
                  <div
                    key={home.id}
                    className={
                      "row " + (selectedId === home.id ? "chosen" : "")
                    }
                  >
                    <button
                      type="button"
                      ref={selectedId === home.id ? selectedRow : null}
                      className="rowOpen"
                      aria-current={selectedId === home.id ? "true" : undefined}
                      onClick={() => trip ? showSheet(home.id) : select(home.id)}
                    >
                    <RentalThumbnail home={home} />
                    <span className="rowBody">
                      <strong className="rowTitle">{home.name}</strong>
                      <span className="rowArea">
                        {home.area} · {home.type}
                      </span>
                      <WalkSummary access={access} />
                      <span className="rowMeta">
                        <span className="rowRent">
                          {rentalPrice(home)} <small>/ mo</small>
                        </span>
                        <span className="rowTime">
                          {trip ? minutes(trip.totalMin) + " min" : "Area pin"}
                        </span>
                      </span>
                      {home.source && (
                        <span className="rowSource">
                          {home.source.name}
                          {home.kind === "programme" && " · Programme rent"}
                          {home.closesOn && (
                            <> · Bids close <SourceCheckDate checkedAt={home.closesOn} showTimezone={false} /></>
                          )}
                        </span>
                      )}
                    </span>
                    </button>
                    {access && (
                      <StationWalkToggle
                        homeName={home.name}
                        pressed={selectedId === home.id && stationWalk}
                        onToggle={() => toggleStationWalk(home.id)}
                      />
                    )}
                  </div>
                  );
                })}
                {data && !showingSample && !homes.length ? (
                  <div className="empty">
                    <strong>{showingListings ? "No current rental listings" : "No housing programmes in this snapshot"}</strong>
                    {showingLocal && localSources.length > 0 && localSources.every((source) => source.status === "missing") && (
                      <p>Run <code>npm run rentals:refresh</code> and reload to see local listings.</p>
                    )}
                  </div>
                ) : data && !results.length && (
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
            areaLimit={areaLimit}
            data={data}
            routing={routing}
            matches={results}
            selected={selected}
            destination={destination}
            filters={filters}
            showStationWalk={Boolean(selected?.access) && stationWalk}
            picking={picking}
            onPick={chooseDestination}
            onCancelPick={() => setPicking(false)}
            onSearch={search}
            onSelect={select}
            onLine={chooseLine}
          >
            {selected && !showingSheet && (
              <TripPreview
                result={selected}
                checkedAt={datasetCheckedAt}
                lines={data.lines}
                stationWalk={stationWalk}
                onStationWalk={() => setStationWalk((on) => !on)}
                onTrip={() => showSheet(selected.home.id)}
                onClose={() => select(null)}
              />
            )}
          </AtlasMap>
        ) : (
          <section id="map" aria-label="Loading rental map" />
        )}
      </main>
      {modal === "allRentals" && !showingSample && (
        <AllRentals
          label={datasetLabel}
          homes={homes}
          checkedAt={datasetCheckedAt}
          onClose={() => setModal("")}
        />
      )}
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
          {showingSample ? (
            <p>
              <strong>Sample rentals.</strong> The {sampleHomes.length} homes, rents and interior
              photographs are illustrative. Fixture snapshot dated {cutoff} (MYT).
            </p>
          ) : showingSnapshot ? (
            <p>
              <strong>Rental listings snapshot.</strong> Last scraped{" "}
              <SourceCheckDate checkedAt={listingSnapshot.scrapedAt} dateStyle="time" />. The listings stay
              until the next published snapshot, so check the original ad for availability. Commutes start
              at the map pin supplied for each listing.
            </p>
          ) : showingListings ? (
            <p>
              <strong>Rental listings.</strong>{" "}
              {datasetCheckedAt && <><UpdatedAt checkedAt={datasetCheckedAt} />.{" "}</>}
              Commutes start at the map pin supplied for each listing.
            </p>
          ) : (
            <p>
              <strong>Housing programmes.</strong> <UpdatedAt checkedAt={checkedAt} />.
              Programme rents are published rates with vacancy unknown. Development pins mark
              the estimated starting point for each commute.
            </p>
          )}
          {showingSnapshot && (
            <ul className="localSourceChecks">
              {listingSnapshot.sources.map(({ name, checkedAt: sourceCheckedAt, count }) => (
                <li key={name}>
                  <strong>{name}</strong> · {count} {count === 1 ? "listing" : "listings"} · scraped{" "}
                  <SourceCheckDate checkedAt={sourceCheckedAt} dateStyle="time" />
                </li>
              ))}
            </ul>
          )}
          {showingLocal && localSources.length > 0 && (
            <ul className="localSourceChecks">
              {localSources.map(({ name, status, checkedAt: sourceCheckedAt, count, lastCount }) => (
                <li key={name}>
                  <strong>{name}</strong>{status !== "available" && " · " + sourceStatuses[status]} · {count} {count === 1 ? "listing" : "listings"}
                  {Number.isInteger(lastCount) && lastCount !== count && ` · ${lastCount} at last refresh`}
                  {sourceCheckedAt && <> · <UpdatedAt checkedAt={sourceCheckedAt} /></>}
                </li>
              ))}
            </ul>
          )}
          {!showingSample && (
            <p>
              See current rental listings from{" "}
              <a href="https://speedhome.com/rent/kuala-lumpur" target="_blank" rel="noopener noreferrer">SpeedHome</a>,{" "}
              <a href="https://roomz.asia/my/locations" target="_blank" rel="noopener noreferrer">Roomz</a>,{" "}
              <a href={beliveInventory} target="_blank" rel="noopener noreferrer">BeLive KLCC</a>,{" "}
              <a href="https://www.mudah.my/kuala-lumpur/rooms-for-rent" target="_blank" rel="noopener noreferrer">Mudah</a>,{" "}
              <a href="https://www.ibilik.com/locations/malaysia/kuala-lumpur/room-rentals" target="_blank" rel="noopener noreferrer">iBilik</a> or{" "}
              <a href={councilPortal} target="_blank" rel="noopener noreferrer">MPSepang</a>.
            </p>
          )}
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
            journey fits the Area within limit, which is separate from the Commute time
            filter for rentals. Green marks shorter trips, through yellow to red
            for longer trips. Each rental uses its own starting walk.
          </p>
          <p>
            <strong>Walking.</strong> Station access uses routed footpaths where
            available. Walk to station draws that route from the rental to the
            nearest station.
          </p>
          <p>
            <a href="/credits.html">Map, transit and asset credits</a>
          </p>
        </Modal>
      )}
    </>
  );
}
