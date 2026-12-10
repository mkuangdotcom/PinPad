import type { OfficeRouting, RailGraph } from "./railGraph";
import { DETOUR_FACTOR, haversineMeters, metersToWalkMinutes } from "./geo";

export const HEAT_MAX_MIN = 90;
export const HEAT_MIN_MIN = 15;
export const HEAT_STEP_MIN = 5;
export const AREA_COLORS = { green: "#22a06b", amber: "#e7a100", red: "#d64550", deepRed: "#7f1d2b" };
const CELL_DEG = 0.0025; // About 275 m in Kuala Lumpur.
const MAX_GRID_CELLS = 250_000;
export const NO_AREA_TIME = 255;
export type AreaGrid = { west: number; south: number; step: number; cols: number; rows: number };
type Seed = { lat: number; lng: number; baseMin: number; maxWalk: number };

/** Merge adjacent cells with the same slider threshold into one rectangle per run. */
export function gridFeatures(grid: AreaGrid, values: Uint8Array): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  for (let row = 0; row < grid.rows; row++) {
    const y = grid.south + row * grid.step;
    for (let col = 0; col < grid.cols;) {
      const start = col;
      const m = values[row * grid.cols + col++];
      while (col < grid.cols && values[row * grid.cols + col] === m) col++;
      if (m === NO_AREA_TIME) continue;
      const x = grid.west + start * grid.step, end = grid.west + col * grid.step;
      features.push({ type: "Feature", properties: { m }, geometry: { type: "Polygon",
        coordinates: [[[x, y], [end, y], [end, y + grid.step], [x, y + grid.step], [x, y]]] } });
    }
  }
  return { type: "FeatureCollection", features };
}

export function areaSeeds(graph: RailGraph, routing: OfficeRouting, maxMinutes: number, atlas: boolean): Seed[] {
  const stops = new Map<string, Seed>();
  for (const [id, node] of Object.entries(graph.nodes)) {
    const seconds = routing.dist.get(id);
    if (seconds === undefined || (atlas && routing.prev.get(id)?.type !== "ride")) continue;
    const baseMin = seconds / 60 + graph.headwayMin(node.route) / 2;
    if (baseMin >= maxMinutes) continue;
    const key = node.lng + "," + node.lat;
    const previous = stops.get(key);
    if (!previous || previous.baseMin > baseMin)
      stops.set(key, { lat: node.lat, lng: node.lng, baseMin, maxWalk: atlas ? 35 : 25 });
  }
  return [{ ...routing.office, baseMin: 0, maxWalk: atlas ? maxMinutes : 25 }, ...stops.values()];
}

/** Use the same time from each boarding stop and the same direct walk as the map estimate. */
export function surfaceFromSeeds(seeds: Seed[], maxMinutes: number, atlas: boolean) {
  const padding = atlas ? 0.05 : 0.03;
  const west = Math.min(...seeds.map(p => p.lng)) - padding, south = Math.min(...seeds.map(p => p.lat)) - padding;
  const east = Math.max(...seeds.map(p => p.lng)) + padding, north = Math.max(...seeds.map(p => p.lat)) + padding;
  let step = CELL_DEG;
  while (Math.ceil((east - west) / step) * Math.ceil((north - south) / step) > MAX_GRID_CELLS) step *= 2;
  const cols = Math.ceil((east - west) / step), rows = Math.ceil((north - south) / step);
  const grid = { west, south, step, cols, rows };
  const values = new Uint8Array(rows * cols).fill(NO_AREA_TIME);
  const minutesPerCell = metersToWalkMinutes(step * 111_000 * DETOUR_FACTOR);
  for (const seed of seeds) {
    const walkBudget = Math.min(maxMinutes - seed.baseMin, seed.maxWalk);
    const radius = Math.ceil(walkBudget / minutesPerCell);
    const cx = Math.floor((seed.lng - west) / step), cy = Math.floor((seed.lat - south) / step);
    for (let j = Math.max(0, cy - radius); j <= Math.min(rows - 1, cy + radius); j++) {
      for (let i = Math.max(0, cx - radius); i <= Math.min(cols - 1, cx + radius); i++) {
        const walk = metersToWalkMinutes(haversineMeters(seed.lat, seed.lng, south + (j + .5) * step,
          west + (i + .5) * step) * DETOUR_FACTOR);
        if (walk > walkBudget) continue;
        const total = seed.baseMin + walk;
        const m = atlas ? Math.ceil(total) : Math.max(1, Math.round(total));
        const index = j * cols + i;
        values[index] = Math.min(values[index], m);
      }
    }
  }
  return { grid, values };
}

export function travelTimeSurface(graph: RailGraph, routing: OfficeRouting, maxMinutes = HEAT_MAX_MIN) {
  const { grid, values } = surfaceFromSeeds(areaSeeds(graph, routing, maxMinutes, false), maxMinutes, false);
  return gridFeatures(grid, values);
}
