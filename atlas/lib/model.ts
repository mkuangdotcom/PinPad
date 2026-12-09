import {
  RailGraph,
  type RailGraphData,
  type Commute,
  type BoardingOption,
} from "../../lib/railGraph";
import { haversineMeters } from "../../lib/geo";
import type { Home } from "./snapshot";
import type { WalkEntry } from "../../lib/types";

export type Position = { lng: number; lat: number };
export type Destination = Position & { name: string };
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
  metres: number;
  min: number;
  shape: number[][];
  routed: boolean;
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

async function asset<T>(file: string, signal: AbortSignal): Promise<T> {
  const response = await fetch("/assets/" + file + ".json", { signal });
  if (!response.ok) throw new Error("Could not load " + file);
  return response.json();
}

export async function loadAtlas(homes: Home[], signal: AbortSignal) {
  const [network, coverage, base, extra] = await Promise.all([
    asset<Network>("network", signal),
    asset<Coverage>("base-coverage", signal),
    asset<Record<string, Walk[]>>("access", signal),
    asset<Record<string, Walk[]>>("line-access", signal),
  ]);
  const graph = new RailGraph(network.graph);
  const lines = new Map(network.lines.map((line) => [line.id, line]));
  const access = new Map<string, Map<string, Access>>();
  const walks = new Map<string, Walk[]>();
  const boarding = new Map<string, BoardingOption[]>();
  for (const home of homes) {
    const choices = new Map<string, Access>();
    const cache = new Map<string, WalkEntry>();
    const paths = [...(base[home.id] ?? []), ...(extra[home.id] ?? [])];
    for (const path of paths) {
      const end = path.shape.at(-1);
      for (const stationId of path.ids) {
        const station = graph.nodes[stationId];
        const line = station && lines.get(station.route);
        if (!line) continue;
        if (end && haversineMeters(end[1], end[0], station.lat, station.lng) > MAX_CACHED_WALK_ENDPOINT_METRES) continue;
        const keys = [line.id];
        if (!busMode(line.category)) keys.push("rail");
        if (line.category === "MRT") keys.push("mrt");
        for (const key of keys) {
          const previous = choices.get(key);
          if (!previous || path.min < previous.min)
            choices.set(key, { ...path, stationId, station, line });
        }
        const old = cache.get(stationId);
        if (!old || old.walkMin > path.min)
          cache.set(stationId, {
            stationId,
            walkMin: path.min,
            meters: path.metres,
            routed: path.routed,
          });
      }
    }
    access.set(home.id, choices);
    walks.set(home.id, paths);
    boarding.set(
      home.id,
      graph.boardingOptions(home.lat, home.lng, [...cache.values()]),
    );
  }
  return { network, coverage, graph, lines, access, walks, boarding };
}
export type AtlasData = Awaited<ReturnType<typeof loadAtlas>>;
export function routeHomes(
  data: AtlasData,
  homes: Home[],
  destination: Destination,
) {
  const routing = data.graph.routeToOffice(destination);
  const trips = new Map(
    homes.map((home) => [
      home.id,
      data.graph.commuteWithAccess(
        home.lat,
        home.lng,
        routing,
        data.boarding.get(home.id)!,
        60,
      ),
    ]),
  );
  return { routing, trips };
}
export type Routing = ReturnType<typeof routeHomes>;
export type Result = { home: Home; trip: Commute; access?: Access };
export function matchingHomes(
  data: Pick<AtlasData, "access">,
  routing: Pick<Routing, "trips">,
  homes: Home[],
  f: Filters,
  limit: number,
): Result[] {
  const matches: Result[] = [];
  for (const home of homes) {
    const trip = routing.trips.get(home.id);
    const access = data.access.get(home.id)?.get(f.line || f.mode);
    const maxWalk = walkLimit(f);
    if (
      !trip ||
      trip.totalMin > limit ||
      (f.min !== null && home.price < f.min) ||
      (f.max !== null && home.price > f.max) ||
      (f.type && home.type !== f.type) ||
      (!f.line && f.mode === "mrt" && !access) ||
      (maxWalk !== null && (!access || access.min > maxWalk))
    )
      continue;
    matches.push({ home, trip, access });
  }
  return matches;
}
