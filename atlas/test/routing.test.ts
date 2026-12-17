import { defaults, homeAccess, indexStops, matchingHomes, routeHomes, type Line, type Walk } from "../lib/model";
import { rideShape } from "../lib/ride-shape";
import { replayEntranceWalks, type EntranceInputs, type EntrancePilot } from "../lib/entrance-walks";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RailGraph, type RailGraphData } from "../../lib/railGraph";
import { metersToWalkMinutes, walkMinutesEstimate } from "../../lib/geo";
import { DESTINATION_WALK_LIMIT, listingWalk } from "../lib/walk-choice";
import { readPublicSnapshot } from "../lib/snapshot";
import { activeServices } from "../../scripts/lib/atlas-gtfs";

const network = JSON.parse(
  readFileSync(
    new URL("../public/assets/network.json", import.meta.url),
    "utf8",
  ),
);
test("T117 permits travel only in the scheduled direction", () => {
  const from = "feeder-T117/0/13",
    to = "feeder-T117/0/14";
  const edge = network.graph.edges.find(
    ([a, b]: string[]) => a === from && b === to,
  );
  assert.deepEqual(edge, [from, to, 62, "forward"] satisfies RailGraphData["edges"][number]);
  assert.match(network.graph.nodes[from].name, /depoh/i);
  assert.match(network.graph.nodes[to].name, /jinjang pintu b/i);
  // Isolate the ride from unrelated transfer paths and final-walk candidates.
  const nodes = {
    [from]: { ...network.graph.nodes[from], lat: 3, lng: 101.6 },
    [to]: { ...network.graph.nodes[to], lat: 3, lng: 101.8 },
  };
  const data: RailGraphData = { nodes, headwayMinByRoute: {}, edges: [edge] };
  const graph = new RailGraph(data);
  assert.equal(graph.routeToOffice(nodes[to]).dist.get(from), edge[2]);
  assert.equal(graph.routeToOffice(nodes[from]).dist.has(to), false);
  const legacy = new RailGraph({
    ...data,
    edges: [[from, to, edge[2], "ride"]],
  });
  assert.equal(legacy.routeToOffice(nodes[from]).dist.get(to), edge[2]);
});

test("Sunway BRT has one line and no city-bus duplicate", () => {
  const sunway = network.lines.filter((line: { name: string }) => /sunway line/i.test(line.name));
  assert.deepEqual(sunway.map((line: { id: string; category: string }) => [line.id, line.category]), [["BRT", "BRT"]]);
  assert(Object.values(network.graph.nodes).some((node) => (node as { route: string }).route === "BRT"));
});

test("Taman Suntex connects feeder and city patterns with different feed coordinates", () => {
  const stops = new Set(["feeder-T413/0/1", "bus-450/1/20"]);
  const transfer = network.graph.edges.find(([a, b, , kind]: [string, string, number, string]) =>
    kind === "xfer" && stops.has(a) && stops.has(b));
  assert(transfer);
  assert(transfer[2] > 60);
});

test("GTFS service selection applies weekday, calendar bounds and date exceptions", () => {
  const date = new Date("2026-12-09T00:00:00Z");
  const runs = { wednesday: "1", start_date: "20261209", end_date: "20261209" };
  const calendar = [
    { ...runs, service_id: "runs" },
    { ...runs, service_id: "removed" },
    { ...runs, service_id: "expired", end_date: "20261208" },
    { ...runs, service_id: "weekend", wednesday: "0", saturday: "1" },
  ];
  const exceptions = [
    { date: "20261209", service_id: "added", exception_type: "1" },
    { date: "20261209", service_id: "removed", exception_type: "2" },
    { date: "20261210", service_id: "runs", exception_type: "2" },
  ];
  assert.deepEqual(activeServices(calendar, exceptions, date), new Set(["runs", "added"]));
});

test("Kapas Suite can walk directly at a 50-minute limit", () => {
  const home = readPublicSnapshot().homes.find((h) => h.id === "kapas")!;
  const destination = { lat: 3.11, lng: 101.69 };
  const graph = new RailGraph(network.graph);
  const routing = graph.routeToOffice(destination);
  const trip = graph.commuteFrom(home.lat, home.lng, routing, [], 60)!;
  assert.equal(trip.boardStationId, "");
  assert.equal(Math.round(trip.totalMin), 46);
  assert.equal(
    trip.totalMin,
    walkMinutesEstimate(home.lat, home.lng, destination.lat, destination.lng),
  );
});

test("a destination walk is offered only within 30 minutes", () => {
  const homes = readPublicSnapshot().homes;
  const bayu = homes.find((h) => h.id === "bayu")!;
  const kapas = homes.find((h) => h.id === "kapas")!;
  const towers = { lat: 3.15786, lng: 101.71173 };
  const offered = listingWalk(bayu, towers, "destination");
  assert(offered);
  assert.equal(offered.canSwitch, true);
  assert.equal(offered.target, "destination");
  assert(offered.destMin <= DESTINATION_WALK_LIMIT);
  assert.equal(listingWalk(bayu, towers, null)?.target, "station");
  const distant = listingWalk(kapas, towers, "destination");
  assert(distant);
  assert.equal(distant.canSwitch, false);
  assert.equal(distant.target, "station");
  assert(distant.destMin > DESTINATION_WALK_LIMIT);
  assert.equal(listingWalk({ ...bayu, locationPrecision: "area" }, towers, "destination"), null);
});

test("area-level pins stay in the list without a commute", () => {
  const sample = readPublicSnapshot().homes.find((h) => h.id === "kapas")!;
  const home = { ...sample, id: "mudah-42", locationPrecision: "area" as const };
  const destination = { name: "Tun Razak Exchange", lat: 3.14277, lng: 101.72 };
  const graph = new RailGraph({ nodes: {}, edges: [], headwayMinByRoute: {} });
  const data = { graph, access: new Map(), boarding: new Map([[home.id, []]]) };
  const routing = routeHomes(data, [home], destination);
  assert.equal(routing.trips.get(home.id), null);
  assert.equal(matchingHomes(data, routing, [home], defaults, 15).length, 1);
  assert.equal(matchingHomes(data, routing, [home], { ...defaults, line: "KGL" }, 90).length, 0);
  assert.equal(matchingHomes(data, routing, [home], { ...defaults, mode: "mrt" }, 90).length, 0);
});

test("the atlas can find a direct walk between 60 and 90 minutes", () => {
  const home = readPublicSnapshot().homes.find((h) => h.id === "kapas")!;
  const destination = { name: "Tun Razak Exchange", lat: 3.14277, lng: 101.72 };
  const graph = new RailGraph({ nodes: {}, edges: [], headwayMinByRoute: {} });
  const data = { graph, access: new Map(), boarding: new Map([[home.id, []]]) };
  const routing = routeHomes(data, [home], destination);
  const trip = routing.trips.get(home.id);
  assert(trip);
  assert.equal(trip.boardStationId, "");
  assert.equal(trip.totalMin, walkMinutesEstimate(home.lat, home.lng, destination.lat, destination.lng));
  assert.equal(matchingHomes(data, routing, [home], defaults, 60).length, 0);
  assert.equal(matchingHomes(data, routing, [home], defaults, 90).length, 1);
});

test("the 45-minute limit includes a bus stop beyond the nearest pattern nodes", () => {
  const home = readPublicSnapshot().homes.find((h) => h.id === "pala")!;
  const graph = new RailGraph(network.graph);
  const paths: import("../lib/model").Walk[] = [
    "access",
    "line-access",
  ].flatMap(
    (file) =>
      JSON.parse(
        readFileSync(
          new URL("../public/assets/" + file + ".json", import.meta.url),
          "utf8",
        ),
      )[home.id],
  );
  const cache = paths.flatMap((path) =>
    path.ids.map((stationId: string) => ({
      stationId,
      walkMin: path.min,
      meters: path.metres,
      routed: path.routed,
    })),
  );
  const destination = { lat: 3.15786, lng: 101.71173 };
  const trip = graph.commuteWithAccess(
    home.lat,
    home.lng,
    graph.routeToOffice(destination),
    graph.boardingOptions(home.lat, home.lng, cache),
    60,
  )!;
  assert.equal(trip.boardStationId, "bus-300/0/29");
  assert.equal(Math.round(trip.totalMin), 42);
});

test("bus 300 follows the Ampang segment without a detour to Maluri", () => {
  const shape = network.shapes["bus-300/0"];
  const nodes = network.graph.nodes;
  const point = (id: number) => {
    const n = nodes["bus-300/0/" + id];
    return [n.lng, n.lat];
  };
  for (let i = 26; i < 39; i++) {
    const start = point(i),
      end = point(i + 1);
    const result = rideShape(shape, start, end);
    assert.equal(result.approximate, false);
    assert.deepEqual(result.points[0], start);
    assert.deepEqual(result.points.at(-1), end);
    for (const p of result.points)
      assert(walkMinutesEstimate(start[1], start[0], p[1], p[0]) < 22);
  }
  assert.equal(rideShape(shape, [101, 3], [101.1, 3]).approximate, true);
});

test("MRT-only requires known MRT access even with no maximum walk", () => {
  const home = readPublicSnapshot().homes[0];
  const graph = new RailGraph({ nodes: {}, edges: [], headwayMinByRoute: {} });
  const trip = graph.commuteFrom(home.lat, home.lng, graph.routeToOffice(home));
  const routing = { trips: new Map([[home.id, trip]]) };
  const data = { access: new Map() };
  assert.equal(matchingHomes(data, routing, [home], defaults, 30).length, 1);
  assert.equal(
    matchingHomes(data, routing, [home], { ...defaults, mode: "mrt" }, 30)
      .length,
    0,
  );
});

test("refreshed bus patterns reuse walks by stop location and estimate new access", () => {
  const home = { lat: 3.15, lng: 101.7 };
  const line: Line = { id: "bus-a", name: "A", shortName: "A", category: "bus", color: "#488ca3" };
  const movedLine = { ...line, id: "bus-b" };
  const graph = new RailGraph({ nodes: {
    oldId: { name: "Moved stop", route: movedLine.id, lat: 3.16, lng: 101.7 },
    newId: { name: "Same stop", route: line.id, lat: 3.151, lng: 101.7 },
  }, edges: [], headwayMinByRoute: {} });
  const cached: Walk = { ids: ["oldId"], stop: [101.7, 3.151], min: 4, metres: 307,
    shape: [[101.7, 3.15], [101.7, 3.151]], routed: true };
  const access = homeAccess(home, [cached], graph,
    new Map([[line.id, line], [movedLine.id, movedLine]]), indexStops(graph.nodes));
  assert.deepEqual(access.paths.map((path) => path.ids), [["newId"]]);
  assert.equal(access.choices.get(line.id)?.stationId, "newId");
  assert.equal(access.choices.get(line.id)?.routed, true);
  assert.equal(access.choices.get(movedLine.id)?.stationId, "oldId");
  assert.equal(access.choices.get(movedLine.id)?.routed, false);
  assert.equal(access.boarding.find((option) => option.id === "oldId")?.routed, false);
});

test("a closer uncached station can satisfy the line or MRT walk limit", () => {
  const home = { lat: 3.15, lng: 101.7 };
  const line: Line = { id: "KGL", name: "Kajang Line", shortName: "KGL", category: "MRT", color: "#008000" };
  const graph = new RailGraph({ nodes: {
    farther: { name: "Cached station", route: line.id, lat: 3.156, lng: 101.7 },
    closer: { name: "New station", route: line.id, lat: 3.152, lng: 101.7 },
  }, edges: [], headwayMinByRoute: {} });
  const cached: Walk = { ids: ["farther"], stop: [101.7, 3.156], min: 16, metres: 1227,
    shape: [[101.7, 3.15], [101.7, 3.156]], routed: true };
  const access = homeAccess(home, [cached], graph, new Map([[line.id, line]]), indexStops(graph.nodes));
  for (const key of [line.id, "mrt", "rail"]) {
    assert.equal(access.choices.get(key)?.stationId, "closer");
    assert.equal(access.choices.get(key)?.routed, false);
    assert(access.choices.get(key)!.min < 10);
  }
  assert.equal(access.boarding.find((option) => option.id === "farther")?.walkMin, 16);
});

const entranceInputs: EntranceInputs = JSON.parse(readFileSync(
  new URL("../data/station-entrances/bukit-bintang.json", import.meta.url), "utf8",
));
const readAccessAsset = (file: string) =>
  readFileSync(new URL("../public/assets/" + file + ".json", import.meta.url), "utf8");
const pilot: EntrancePilot = JSON.parse(readAccessAsset("entrance-walks"));

test("the saved walking responses replay the exact asset and keep both endpoints", () => {
  const built = replayEntranceWalks(entranceInputs);
  assert.deepEqual(built, pilot);
  assert.equal(JSON.stringify(built) + "\n", readAccessAsset("entrance-walks"));
  for (const [id, osmNode, metres] of [
    ["bayu", 12528922456, 307],
    ["kiara", 12528922456, 393],
    ["balau", 5040821686, 1056],
  ] as const) {
    const { origin, walk } = built.homes[id];
    const home = readPublicSnapshot().homes.find((h) => h.id === id)!;
    assert(walk);
    assert.equal(walk.entrance.osmNode, osmNode);
    assert.equal(Math.round(walk.metres), metres);
    assert.deepEqual(origin, [home.lng, home.lat]);
    assert.deepEqual(walk.shape[0], origin);
    assert.deepEqual(walk.shape.at(-1), [walk.entrance.lng, walk.entrance.lat]);
  }
  assert.equal(built.homes.seri.walk, null);
});

test("a same-letter Monorail door cannot replace an unavailable Kajang door", () => {
  const inputs = structuredClone(entranceInputs);
  const kajang = inputs.entrances.find((door) => door.ref === "A")!;
  kajang.inbound = false;
  // Give the Monorail door an otherwise valid, shorter response to exercise membership.
  const monorail = { ...kajang, osmNode: 5858640712, inbound: true };
  inputs.entrances.push(monorail);
  const bayu = inputs.homes.bayu;
  const shorter = bayu.routes.find((route) => route.osmNode === kajang.osmNode)!;
  bayu.routes.push({ ...shorter, osmNode: monorail.osmNode, metres: 200 });
  assert.equal(replayEntranceWalks(inputs).homes.bayu.walk?.entrance.ref, "F");
});

test("shorter routes to the unverified Kajang portals are skipped", () => {
  const inputs = structuredClone(entranceInputs);
  for (const route of inputs.homes.bayu.routes) {
    if ([5040821689, 5040821684].includes(route.osmNode)) route.metres = 200;
  }
  assert.equal(replayEntranceWalks(inputs).homes.bayu.walk?.entrance.ref, "A");
});

const snapshotHomes = readPublicSnapshot().homes;
const baselineWalks: Record<string, Walk[]> = JSON.parse(readAccessAsset("line-access"));
const allWalks: Record<string, Walk[]> = JSON.parse(readAccessAsset("access"));
const graph = new RailGraph(network.graph);
const lines = new Map<string, Line>(network.lines.map((line: Line) => [line.id, line]));
const locations = indexStops(graph.nodes);
const accessFor = (home: (typeof snapshotHomes)[number], entrancePilot?: EntrancePilot) =>
  homeAccess(home, [...(allWalks[home.id] ?? []), ...(baselineWalks[home.id] ?? [])],
    graph, lines, locations, entrancePilot);

test("fallbacks keep the centre estimate or recompute access if a pin moves", () => {
  const seri = snapshotHomes.find((home) => home.id === "seri")!;
  const fallback = accessFor(seri, pilot).choices.get("KGL")!;
  assert.equal(fallback.stationId, "KG18A");
  assert.equal(fallback.entrance, undefined);
  assert.equal(fallback.entranceUnverified, true);
  assert.equal(fallback.metres, 1263);

  const bayu = snapshotHomes.find((home) => home.id === "bayu")!;
  const moved = { ...bayu, lat: bayu.lat + 0.00001 };
  const afterMove = accessFor(moved, pilot);
  const estimate = afterMove.choices.get("KGL")!;
  assert.equal(estimate.stationId, "KG18A");
  assert.equal(estimate.entrance, undefined);
  assert.equal(estimate.entranceUnverified, true);
  assert.equal(estimate.routed, false);
  assert.equal(afterMove.paths.length, 0);

  const jati = snapshotHomes.find((home) => home.id === "jati")!;
  assert.deepEqual(accessFor(jati, pilot), accessFor(jati));
  assert.equal(accessFor(jati, pilot).choices.get("KGL")?.entranceUnverified, false);
});

test("a slower entrance walk replaces the centre for filters and boarding", () => {
  const bayu = snapshotHomes.find((home) => home.id === "bayu")!;
  const longer = structuredClone(pilot);
  const walk = longer.homes.bayu.walk!;
  walk.metres = 1151;
  const result = accessFor(bayu, longer);
  const access = result.choices.get("KGL")!;
  assert.equal(access.stationId, "KG18A");
  assert.equal(access.entrance?.ref, "A");
  assert.equal(access.min, metersToWalkMinutes(walk.metres));
  assert.equal(result.boarding.find(({ id }) => id === "KG18A")?.walkMin, access.min);
  assert.equal(Math.round(access.min), 15);

  const data = {
    graph,
    boarding: new Map([[bayu.id, result.boarding]]),
    access: new Map([[bayu.id, result.choices]]),
  };
  const routing = routeHomes(data, [bayu], { ...graph.nodes.KG16, name: "Pasar Seni" });
  assert.equal(matchingHomes(data, routing, [bayu], { ...defaults, line: "KGL", walk: 15 }, 90).length, 0);
  assert.equal(matchingHomes(data, routing, [bayu], { ...defaults, line: "KGL", walk: 20 }, 90).length, 1);
});
