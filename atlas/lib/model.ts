import {
  RailGraph,
  type RailGraphData,
  type Commute,
  type BoardingOption,
} from "../../lib/railGraph";
import { DETOUR_FACTOR, haversineMeters, metersToWalkMinutes } from "../../lib/geo";
import type { Home } from "./snapshot";
import { hasAreaPin } from "./rental-sources.mjs";
import type { WalkEntry } from "../../lib/types";
import type { Entrance, EntrancePilot } from "./entrance-walks";

export type Position = { lng: number; lat: number };
export type Destination = Position & { name: string };
export const MAX_TRAVEL_TIME = 90;
export const initialDestination: Destination = {
  name: "Petronas Twin Towers",
  lng: 101.71173,
  lat: 3.15786,
};
export type Line = {
  id: string;
  shortName: string;
  name: string;
  category: string;
  color: string;
  shape?: number[][];
  paths?: string[];
};
export type Network = {
  lines: Line[];
  shapes: Record<string, number[][]>;
  graph: RailGraphData;
  provenance: {
    serviceDate: string;
    timezone: "Asia/Kuala_Lumpur";
    feeds: { category: string; url: string; sha256: string }[];
  };
};
export type Walk = {
  ids: string[];
  stop?: [lng: number, lat: number];
  metres: number;
  min: number;
  shape: number[][];
  routed: boolean;
  entrance?: Entrance;
  entranceUnverified?: boolean;
};
export type Access = Walk & {
  stationId: string;
  station: RailGraphData["nodes"][string];
  line: Line;
};
export type Filters = {
  line: string;
  min: number | null;
  max: number | null;
  walk: number | null;
  type: string;
  mode: "rail" | "mrt";
};
export const defaults: Filters = {
  line: "",
  min: null,
  max: null,
  walk: null,
  type: "",
  mode: "rail",
};
export const walkLimit = (f: Filters) => f.walk ?? (f.line ? 15 : null);
export const money = (n: number) => "RM " + n.toLocaleString("en-MY");
export const minutes = (n: number) => Math.round(n);
export const busMode = (mode: string) => mode === "bus" || mode === "feeder";
export const isBusRide = (line?: Line) =>
  !!line && (busMode(line.category) || line.category === "BRT");
export type Coverage = { region: number[]; detail: number[][] };
// A rebuilt trip can reuse a pattern index for a different stop. Allow for
// the foot router's endpoint snap when matching cached walks to the new graph.
const MAX_CACHED_WALK_ENDPOINT_METRES = 100;
const MAX_ESTIMATED_ACCESS_MINUTES = 20;

function stopKey(lng: number, lat: number) {
  return `${lng.toFixed(6)},${lat.toFixed(6)}`;
}

function accessKeys(line: Line) {
  const keys = [line.id];
  if (!busMode(line.category)) keys.push("rail");
  if (line.category === "MRT") keys.push("mrt");
  return keys;
}

export function indexStops(nodes: RailGraphData["nodes"]) {
  const locations = new Map<string, string[]>();
  for (const [id, node] of Object.entries(nodes)) {
    const key = stopKey(node.lng, node.lat);
    const ids = locations.get(key) ?? [];
    ids.push(id);
    locations.set(key, ids);
  }
  return locations;
}

export function homeAccess(
  home: Position & { id?: string },
  paths: Walk[],
  graph: RailGraph,
  lines: Map<string, Line>,
  locations: ReturnType<typeof indexStops>,
  pilot?: EntrancePilot,
) {
  const choices = new Map<string, Access>();
  const walks = new Map<string, Walk>();
  const pilotHome = home.id ? pilot?.homes[home.id] : undefined;
  const moved = pilotHome && (home.lng !== pilotHome.origin[0] || home.lat !== pilotHome.origin[1]);
  const pilotStation = pilot && pilotHome && lines.has(pilot.lineId) &&
    graph.nodes[pilot.stationId]?.route === pilot.lineId ? pilot.stationId : undefined;
  for (const path of moved ? [] : paths) {
    // A stored stop location can outlive the bus pattern IDs from the old graph.
    const ids = path.stop ? locations.get(stopKey(...path.stop)) ?? [] : path.ids;
    const end = path.shape.at(-1);
    for (const stationId of ids) {
      const station = graph.nodes[stationId];
      if (!station || !lines.has(station.route)) continue;
      if (!path.stop && end && haversineMeters(end[1], end[0], station.lat, station.lng) > MAX_CACHED_WALK_ENDPOINT_METRES) continue;
      const previous = walks.get(stationId);
      if (!previous || path.min < previous.min) {
        walks.set(stationId, { ...path, ids: [stationId], entranceUnverified: stationId === pilotStation });
      }
    }
  }
  if (pilotStation && !moved && pilotHome?.walk) {
    const walk = pilotHome.walk;
    // A route to a usable door supersedes any route to the stop coordinate.
    walks.set(pilotStation, {
      ...walk, ids: [pilotStation], min: metersToWalkMinutes(walk.metres), routed: true,
    });
  }
  for (const [stationId, path] of walks) {
    const station = graph.nodes[stationId];
    const line = lines.get(station.route)!;
    for (const key of accessKeys(line)) {
      const previous = choices.get(key);
      if (!previous || path.min < previous.min) choices.set(key, { ...path, stationId, station, line });
    }
  }

  for (const [stationId, station] of Object.entries(graph.nodes)) {
    if (walks.has(stationId)) continue;
    const line = lines.get(station.route);
    if (!line) continue;
    const metres = haversineMeters(home.lat, home.lng, station.lat, station.lng) * DETOUR_FACTOR;
    const min = metersToWalkMinutes(metres);
    if (min > MAX_ESTIMATED_ACCESS_MINUTES) continue;
    for (const key of accessKeys(line)) {
      const previous = choices.get(key);
      if (!previous || min < previous.min) {
        choices.set(key, { ids: [stationId], metres: Math.round(metres), min, shape: [],
          routed: false, entranceUnverified: stationId === pilotStation, stationId, station, line });
      }
    }
  }
  const cache: WalkEntry[] = [...walks].map(([stationId, path]) => ({
    stationId, walkMin: path.min, meters: path.metres, routed: path.routed,
  }));
  return { choices, paths: [...walks.values()], boarding: graph.boardingOptions(home.lat, home.lng, cache) };
}

async function asset<T>(file: string, signal: AbortSignal): Promise<T> {
  const response = await fetch("/assets/" + file + ".json", { signal });
  if (!response.ok) throw new Error("Could not load " + file);
  return response.json();
}

export async function loadAtlas(homes: Home[], signal: AbortSignal) {
  const [network, coverage, base, extra, pilot] = await Promise.all([
    asset<Network>("network", signal),
    asset<Coverage>("base-coverage", signal),
    asset<Record<string, Walk[]>>("access", signal),
    asset<Record<string, Walk[]>>("line-access", signal),
    asset<EntrancePilot>("entrance-walks", signal),
  ]);
  const graph = new RailGraph(network.graph);
  const lines = new Map(network.lines.map((line) => [line.id, line]));
  const locations = indexStops(graph.nodes);
  const access = new Map<string, Map<string, Access>>();
  const walks = new Map<string, Walk[]>();
  const boarding = new Map<string, BoardingOption[]>();
  for (const home of homes) {
    if (hasAreaPin(home)) {
      access.set(home.id, new Map());
      walks.set(home.id, []);
      boarding.set(home.id, []);
      continue;
    }
    const paths = [...(base[home.id] ?? []), ...(extra[home.id] ?? [])];
    const result = homeAccess(home, paths, graph, lines, locations, pilot);
    access.set(home.id, result.choices);
    walks.set(home.id, result.paths);
    boarding.set(home.id, result.boarding);
  }
  return { network, coverage, graph, lines, access, walks, boarding };
}
export type AtlasData = Awaited<ReturnType<typeof loadAtlas>>;
export function routeHomes(
  data: Pick<AtlasData, "graph" | "boarding">,
  homes: Home[],
  destination: Destination,
) {
  const routing = data.graph.routeToOffice(destination);
  const trips = new Map(
    homes.map((home) => [
      home.id,
      hasAreaPin(home)
        ? null
        : data.graph.commuteWithAccess(
          home.lat,
          home.lng,
          routing,
          data.boarding.get(home.id)!,
          MAX_TRAVEL_TIME,
        ),
    ]),
  );
  return { routing, trips };
}
export type Routing = ReturnType<typeof routeHomes>;
export type Result = { home: Home; trip: Commute | null; access?: Access };
export function matchingHomes(
  data: Pick<AtlasData, "access">,
  routing: Pick<Routing, "trips">,
  homes: Home[],
  f: Filters,
  limit: number,
): Result[] {
  const matches: Result[] = [];
  for (const home of homes) {
    const trip = routing.trips.get(home.id) ?? null;
    const access = data.access.get(home.id)?.get(f.line || f.mode);
    const maxWalk = walkLimit(f);
    const priceType = (f.min !== null && home.price < f.min)
      || (f.max !== null && home.price > f.max)
      || (f.type && home.type !== f.type);
    if (priceType) continue;
    if (hasAreaPin(home)) {
      if (f.line || f.mode === "mrt" || maxWalk !== null) continue;
      matches.push({ home, trip: null });
      continue;
    }
    if (
      !trip ||
      trip.totalMin > limit ||
      (!f.line && f.mode === "mrt" && !access) ||
      (maxWalk !== null && (!access || access.min > maxWalk))
    )
      continue;
    matches.push({ home, trip, access });
  }
  return matches;
}
