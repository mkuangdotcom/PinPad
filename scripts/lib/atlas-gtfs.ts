import { unzipSync } from "fflate";
import { haversineMeters } from "../../lib/geo";
import type { RailGraphData } from "../../lib/railGraph";
import type { Network } from "../../atlas/lib/model";
import { hmsToSecs, parseCsv, titleCase, type Row } from "./gtfs";

type Point = [lng: number, lat: number];
type StopTime = { id: string; sequence: number; arrival: number; departure: number };
type Trip = { row: Row; stops: StopTime[]; frequencies: Row[] };
type Feed = ReturnType<typeof readFeed>;
type GraphNode = RailGraphData["nodes"][string] & { shape?: string };

const weekdays = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

function addToGroup<K, V>(groups: Map<K, V[]>, key: K, value: V) {
  let group = groups.get(key);
  if (!group) groups.set(key, (group = []));
  group.push(value);
}

export function activeServices(calendar: Row[], exceptions: Row[], date: Date) {
  const day = weekdays[date.getUTCDay()];
  const ymd = date.toISOString().slice(0, 10).replaceAll("-", "");
  const active = new Set(
    calendar.filter((row) => row[day] === "1" && row.start_date <= ymd && ymd <= row.end_date)
      .map((row) => row.service_id),
  );
  for (const row of exceptions) {
    if (row.date !== ymd) continue;
    if (row.exception_type === "1") active.add(row.service_id);
    if (row.exception_type === "2") active.delete(row.service_id);
  }
  return active;
}

function point(lng: string, lat: string): Point {
  const x = Number(lng), y = Number(lat);
  if (!lng || !lat || !Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 180 || Math.abs(y) > 90) {
    throw new Error(`Invalid GTFS coordinates ${lng}, ${lat}`);
  }
  return [x, y];
}

function readFeed(zip: Uint8Array, date: Date, category: string) {
  const files = unzipSync(zip, { filter: ({ name }) => !name.startsWith("__MACOSX/") });
  function read(name: string, optional = false) {
    const entry = files[`${name}.txt`];
    if (entry) return parseCsv(new TextDecoder().decode(entry));
    if (optional) return [];
    throw new Error(`${category} is missing ${name}.txt`);
  }

  const active = activeServices(read("calendar", true), read("calendar_dates", true), date);
  const routes = read("routes").filter((row) => (row.status ?? "valid") === "valid");
  const routeIds = new Set(routes.map((row) => row.route_id));
  const stops = new Map(read("stops").filter((row) => (row.status ?? "valid") === "valid")
    .map((row) => [row.stop_id, row]));
  const trips = new Map<string, Trip>();
  for (const row of read("trips")) {
    if (active.has(row.service_id) && routeIds.has(row.route_id)) {
      trips.set(row.trip_id, { row, stops: [], frequencies: [] });
    }
  }
  for (const row of read("stop_times")) {
    const trip = trips.get(row.trip_id);
    if (!trip) continue;
    trip.stops.push({ id: row.stop_id, sequence: Number(row.stop_sequence),
      arrival: hmsToSecs(row.arrival_time), departure: hmsToSecs(row.departure_time) });
  }
  for (const row of read("frequencies", true)) trips.get(row.trip_id)?.frequencies.push(row);

  const tripsByRoute = new Map<string, Trip[]>();
  for (const trip of trips.values()) {
    if (trip.stops.length < 2) continue;
    if (trip.stops.some((stop) => !stops.has(stop.id))) {
      throw new Error(`${category} trip ${trip.row.trip_id} references a missing or inactive stop`);
    }
    trip.stops.sort((a, b) => a.sequence - b.sequence);
    addToGroup(tripsByRoute, trip.row.route_id, trip);
  }
  if (!tripsByRoute.size) throw new Error(`${category} has no usable trips on ${date.toISOString().slice(0, 10)}`);

  const shapeRows = new Map<string, Row[]>();
  for (const row of read("shapes")) addToGroup(shapeRows, row.shape_id, row);
  const shapes = new Map<string, Point[]>();
  for (const [id, rows] of shapeRows) {
    shapes.set(id, rows.sort((a, b) => Number(a.shape_pt_sequence) - Number(b.shape_pt_sequence))
      .map((row) => point(row.shape_pt_lon, row.shape_pt_lat)));
  }
  return { routes, stops, tripsByRoute, shapes };
}

function median(values: number[]) {
  values.sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  return values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
}

function busHeadway(trips: Trip[]) {
  const frequencies = trips.flatMap((trip) => trip.frequencies.map((row) => Number(row.headway_secs) / 60));
  if (frequencies.length) return median(frequencies);
  const departures = [...new Set(trips.map((trip) => trip.stops[0].departure))].filter(Number.isFinite).sort((a, b) => a - b);
  const gaps = departures.slice(1).map((dep, index) => (dep - departures[index]) / 60);
  return gaps.length ? median(gaps) : 30;
}

function railHeadway(trips: Trip[]) {
  let duration = 0, weighted = 0;
  for (const trip of trips) {
    for (const row of trip.frequencies) {
      const span = hmsToSecs(row.end_time) - hmsToSecs(row.start_time);
      if (span <= 0) continue;
      duration += span;
      weighted += Number(row.headway_secs) * span;
    }
  }
  return duration ? Math.round(weighted / duration / 60) : Math.round(busHeadway(trips));
}

function atlasStop(feed: Feed, stopId: string, route: string) {
  const stop = feed.stops.get(stopId)!;
  const [lng, lat] = point(stop.stop_lon, stop.stop_lat);
  return { name: titleCase(stop.stop_name), route, lng, lat };
}

function shapeFor(feed: Feed, trip: Trip): Point[] {
  return (feed.shapes.get(trip.row.shape_id) ?? []).map(([lng, lat]) => [
    Number(lng.toFixed(5)), Number(lat.toFixed(5)),
  ]);
}

function addRail(feed: Feed, network: Network) {
  const { nodes, edges, headwayMinByRoute } = network.graph;
  const rides = new Map<string, number[]>();
  for (const row of feed.routes) {
    const id = row.route_id;
    const trips = feed.tripsByRoute.get(id);
    if (!trips) continue;
    const trip = trips.find((trip) => trip.row.direction_id === "0") ?? trips[0];
    const prefix = { MRT: "MRT ", LRT: "LRT ", BRT: "BRT " }[row.category] ?? "";
    const name = row.route_long_name.startsWith(prefix) ? row.route_long_name : prefix + row.route_long_name;
    const shape = shapeFor(feed, trip);
    network.lines.push({ id, shortName: row.route_short_name, name, category: row.category,
      color: `#${row.route_color}`, shape: shape.length >= 2 ? shape : trip.stops.map(({ id }) => {
        const stop = atlasStop(feed, id, row.route_id);
        return [stop.lng, stop.lat];
      }) });
    headwayMinByRoute[id] = railHeadway(trips);
    for (const { stops } of trips) {
      for (const stop of stops) nodes[stop.id] ??= atlasStop(feed, stop.id, id);
      for (let i = 1; i < stops.length; i++) {
        const from = stops[i - 1], to = stops[i];
        const seconds = to.arrival - from.departure;
        if (seconds > 0 && seconds <= 1800) addToGroup(rides, JSON.stringify([from.id, to.id].sort()), seconds);
      }
    }
  }
  for (const [pair, times] of rides) {
    const [a, b]: [string, string] = JSON.parse(pair);
    edges.push([a, b, Math.round(times.reduce((a, b) => a + b) / times.length), "ride"]);
  }
}

function addBuses(feed: Feed, category: "feeder" | "bus", network: Network, platforms: Map<string, string[]>) {
  const { nodes, edges, headwayMinByRoute } = network.graph;
  for (const row of feed.routes) {
    // Sunway BRT is represented by BRT from the rail feed.
    if (category === "bus" && row.route_id === "B1000") continue;
    const trips = feed.tripsByRoute.get(row.route_id);
    if (!trips) continue;
    const shortName = (row.route_short_name || row.route_long_name || row.route_id).trim();
    const id = `${category}-${shortName}`;
    if (id in headwayMinByRoute) throw new Error(`Duplicate atlas line ID ${id}`);
    const patterns = new Map<string, Trip[]>();
    for (const trip of trips) addToGroup(patterns, JSON.stringify([trip.row.direction_id, trip.row.shape_id]), trip);
    const paths: string[] = [], headways: number[] = [];
    let index = 0;
    for (const pattern of patterns.values()) {
      // Keep a representative complete trip for each published direction and shape.
      const trip = pattern.reduce((best, next) => next.stops.length > best.stops.length ? next : best);
      const path = `${id}/${index++}`;
      const shape = shapeFor(feed, trip);
      if (shape.length >= 2) {
        network.shapes[path] = shape;
        paths.push(path);
      }
      headways.push(busHeadway(pattern));
      for (const [i, stop] of trip.stops.entries()) {
        const key = `${path}/${i}`;
        const location = atlasStop(feed, stop.id, id);
        const node: GraphNode = { ...location, lng: Number(location.lng.toFixed(6)),
          lat: Number(location.lat.toFixed(6)), kind: "bus", shape: path };
        nodes[key] = node;
        addToGroup(platforms, `${node.lng},${node.lat}`, key);
        if (i === 0) continue;
        const seconds = stop.arrival - trip.stops[i - 1].departure;
        if (seconds >= 0 && seconds < 3600) edges.push([`${path}/${i - 1}`, key, Math.max(8, seconds), "forward"]);
      }
    }
    const description = category === "feeder" ? titleCase(trips[0].row.trip_headsign || "Feeder bus") : row.route_long_name;
    headwayMinByRoute[id] = Number(Math.max(3, Math.min(90, median(headways))).toFixed(1));
    network.lines.push({ id, shortName, category, name: `${shortName} · ${description}`,
      color: category === "bus" ? "#488ca3" : "#67a3b2", paths });
  }
}

function addTransfers(network: Network, rail: string[], platforms: Map<string, string[]>) {
  const { nodes, edges } = network.graph;
  function distance(a: string, b: string) {
    return haversineMeters(nodes[a].lat, nodes[a].lng, nodes[b].lat, nodes[b].lng);
  }
  for (const [i, from] of rail.entries()) {
    for (let j = i + 1; j < rail.length; j++) {
      const to = rail[j];
      if (nodes[from].route === nodes[to].route) continue;
      const metres = distance(from, to);
      if (metres <= 450) edges.push([from, to, Math.max(120, Math.round(90 + metres / 1.2)), "xfer"]);
    }
  }
  const byStopName = new Map<string, string[]>();
  for (const keys of platforms.values()) {
    for (const to of rail) {
      const metres = distance(keys[0], to);
      if (metres > 260) continue;
      for (const from of keys) edges.push([from, to, Math.round(60 + metres * 1.35 / 1.25), "xfer"]);
    }
    for (const [i, from] of keys.entries()) {
      // Feeder and city feeds can give one stop slightly different coordinates
      // and can prefix its name with a stop code. Keep directional suffixes.
      const name = nodes[from].name.toLowerCase().replace(/^[a-z]+\d+\s+/, "");
      addToGroup(byStopName, name, from);
      for (let j = i + 1; j < keys.length; j++) {
        const to = keys[j];
        if (nodes[from].route !== nodes[to].route) edges.push([from, to, 60, "xfer"]);
      }
    }
  }
  for (const keys of byStopName.values()) {
    for (const [i, from] of keys.entries()) {
      for (let j = i + 1; j < keys.length; j++) {
        const to = keys[j];
        if (nodes[from].route.split("-")[0] === nodes[to].route.split("-")[0]) continue;
        const metres = distance(from, to);
        if (metres > 0 && metres <= 15) edges.push([from, to, Math.round(60 + metres * 1.35 / 1.25), "xfer"]);
      }
    }
  }
}

export function buildAtlasNetwork(inputs: { category: string; bytes: Uint8Array }[], date: Date, provenance: Network["provenance"]) {
  const [rail, feeder, city] = inputs.map(({ bytes, category }) => readFeed(bytes, date, category));
  const network: Network = { provenance, lines: [], shapes: {}, graph: { nodes: {}, edges: [], headwayMinByRoute: {} } };
  const platforms = new Map<string, string[]>();
  addRail(rail, network);
  const railIds = Object.keys(network.graph.nodes);
  addBuses(feeder, "feeder", network, platforms);
  addBuses(city, "bus", network, platforms);
  addTransfers(network, railIds, platforms);
  return network;
}
