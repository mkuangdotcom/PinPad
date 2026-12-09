import { defaults, matchingHomes } from "../lib/model";
import { rideShape } from "../lib/ride-shape";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RailGraph, type RailGraphData } from "../../lib/railGraph";
import { walkMinutesEstimate } from "../../lib/geo";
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
  assert.deepEqual(edge, [from, to, 62, "forward"]);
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
