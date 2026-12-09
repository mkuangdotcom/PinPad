import { haversineMeters } from "../../lib/geo";

type Coordinates = [lng: number, lat: number];

export type Entrance = { osmNode: number; ref: string; lng: number; lat: number };
export type EntranceWalk = { entrance: Entrance; metres: number; shape: Coordinates[] };
export type EntrancePilot = {
  stationId: string;
  lineId: string;
  checkedOn: string;
  sources: Record<string, string>;
  homes: Record<string, { origin: Coordinates; walk: EntranceWalk | null }>;
};

export type EntranceInputs = {
  stationId: string;
  lineId: string;
  stopArea: number;
  checkedOn: string;
  sources: Record<string, string>;
  stopAreas: { id: number; version: number; ref: string; entrances: number[] }[];
  entrances: (Entrance & { inbound: boolean })[];
  homes: Record<string, {
    origin: Coordinates;
    routes: { osmNode: number; metres: number; shape: Coordinates[] }[];
  }>;
};

// These limits apply to the reviewed pin and door joins in this pilot.
const MAX_PIN_JOIN_METRES = 20;
const MAX_DOOR_JOIN_METRES = 1;

function distance(a: Coordinates, b: Coordinates) {
  return haversineMeters(a[1], a[0], b[1], b[0]);
}

export function replayEntranceWalks(inputs: EntranceInputs): EntrancePilot {
  const stopArea = inputs.stopAreas.find((area) =>
    area.id === inputs.stopArea && area.ref === inputs.stationId);
  if (!stopArea) throw new Error("Missing pilot station stop area");
  const entrances = new Map(inputs.entrances
    .filter(({ osmNode, inbound }) => inbound && stopArea.entrances.includes(osmNode))
    .map(({ osmNode, ref, lng, lat }) => [osmNode, { osmNode, ref, lng, lat }]));

  const homes: EntrancePilot["homes"] = {};
  for (const [id, { origin, routes }] of Object.entries(inputs.homes)) {
    let walk: EntranceWalk | null = null;
    for (const route of routes) {
      const entrance = entrances.get(route.osmNode);
      if (!entrance || route.shape.length < 2 || !(route.metres > 0)) continue;
      const door: Coordinates = [entrance.lng, entrance.lat];
      const pinJoin = distance(origin, route.shape[0]);
      const doorJoin = distance(route.shape.at(-1)!, door);
      if (!(pinJoin <= MAX_PIN_JOIN_METRES && doorJoin <= MAX_DOOR_JOIN_METRES)) continue;
      const metres = route.metres + pinJoin + doorJoin;
      if (walk && metres >= walk.metres) continue;
      walk = { entrance, metres, shape: [origin, ...route.shape, door] };
    }
    homes[id] = { origin, walk };
  }
  const { stationId, lineId, checkedOn, sources } = inputs;
  return { stationId, lineId, checkedOn, sources, homes };
}
