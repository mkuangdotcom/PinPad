import { AREA_COLORS } from "../../lib/travelTime";
import { rideShape } from "./ride-shape";
import maplibregl from "maplibre-gl";
import { districtLabels, landmarks, shelter } from "./places.js";
import {
  basemap,
  transitLayers,
  collection,
  point,
  line,
  lineColor,
  isBus,
  modeName,
} from "./map-style.js";

export const project = ({ lng, lat }) => [lng, lat];
export const unproject = ([lng, lat]) => ({ lng, lat });

const empty = () => collection([]);
const font = ["Noto Sans Regular"];

const boundsOf = (coords) =>
  coords.reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds());
export class CityMap {
  constructor(container, coverage, network) {
    this.el = container;
    this.rail = network;
    this.route = [];
    this.layers = [];
    this.lines = new Map(network.lines.map((l) => [l.id, l]));
    this.enabled = new Set(network.lines.map((l) => l.category));
    this.native = new maplibregl.Map({
      container,
      style: basemap(coverage),
      center: [101.7086, 3.1554],
      zoom: 14.38,
      minZoom: 9,
      maxZoom: 18.2,
      maxBounds: [
        [101.34, 2.69],
        [101.98, 3.4],
      ],
      attributionControl: false,
      interactive: true,
      canvasContextAttributes: { antialias: true },
      fadeDuration: 0,
      renderWorldCopies: false,
      pitchWithRotate: false,
    });
    this.ready = new Promise((resolve, reject) =>
      this.native.once("load", () => {
        try {
          this.setup();
          resolve();
        } catch (error) {
          reject(error);
        }
      }),
    );
    this.observer = new ResizeObserver(() => {
      this.native.resize();
    });
    this.observer.observe(container);
  }
  setup() {
    const m = this.native;
    m.addSource("commute-area", { type: "geojson", data: empty(), tolerance: 0 });
    m.addLayer({
      id: "commute-area-fill", type: "fill", source: "commute-area",
      filter: ["<=", ["get", "m"], 30],
      paint: { "fill-opacity": 0.22, "fill-antialias": false,
        "fill-color": ["interpolate", ["linear"], ["get", "m"], 15, AREA_COLORS.green, 40, AREA_COLORS.amber,
          65, AREA_COLORS.red, 90, AREA_COLORS.deepRed] },
    }, m.getLayer("buildings-0") ? "buildings-0" : "region-labels");
    const districts = districtLabels.map(([name, lng, lat]) =>
      point([lng, lat], { name }),
    );
    const parks = landmarks
      .filter((l) => l[3] === "park")
      .map(([name, lng, lat]) => point([lng, lat], { name }));
    for (const [id, features] of [
      ["districts", districts],
      ["parks", parks],
    ]) {
      m.addSource(id, { type: "geojson", data: collection(features) });
      m.addLayer({
        id,
        type: "symbol",
        source: id,
        minzoom: 13,
        layout: {
          "text-field": ["get", "name"],
          "text-font": font,
          "text-size": id === "parks" ? 11 : 10,
          "text-letter-spacing": id === "parks" ? 0 : 0.13,
          "text-max-width": 12,
        },
        paint: {
          "text-color": id === "parks" ? "#607e55" : "#757d70",
          "text-halo-color": "#f8f8ee",
          "text-halo-width": 1.5,
        },
      });
    }
    this.layers = transitLayers(m, this.rail);
    m.addSource("focused-line", { type: "geojson", data: empty() });
    m.addLayer({
      id: "focused-case",
      type: "line",
      source: "focused-line",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#fffef6", "line-width": 7 },
    });
    m.addLayer({
      id: "focused-route",
      type: "line",
      source: "focused-line",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": ["get", "color"], "line-width": 4 },
    });
    m.moveLayer("focused-case", "bus-stops");
    m.moveLayer("focused-route", "bus-stops");
    m.addSource("cover", {
      type: "geojson",
      data: collection(shelter.map((s) => line(s, {}))),
    });
    m.addLayer({
      id: "cover-outer",
      type: "line",
      source: "cover",
      layout: { visibility: "none", "line-join": "round", "line-cap": "round" },
      paint: { "line-width": 9, "line-color": "#fffdf5" },
    });
    m.addLayer({
      id: "cover-line",
      type: "line",
      source: "cover",
      layout: { visibility: "none", "line-join": "round", "line-cap": "round" },
      paint: {
        "line-color": "#4b9274",
        "line-width": 6,
        "line-dasharray": [2, 0.7],
      },
    });
    m.addSource("journey", { type: "geojson", data: empty() });
    for (const [id, kind, width, paint] of [
      [
        "estimated-ride",
        "estimated-ride",
        4,
        { "line-color": ["get", "color"], "line-dasharray": [1.2, 1.4] },
      ],
      ["trip-rim", "ride", 8, { "line-color": "#fffdf6" }],
      ["trip-ride", "ride", 5, { "line-color": ["get", "color"] }],
      ["walk-rim", "walk", 5.5, { "line-color": "#fffdf5" }],
      [
        "trip-walk",
        "walk",
        3,
        { "line-color": ["get", "color"], "line-dasharray": [0.35, 1.35] },
      ],
    ])
      m.addLayer({
        id,
        type: "line",
        source: "journey",
        filter: ["==", ["get", "kind"], kind],
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-width": width, ...paint },
      });
    m.addSource("trip-stations", { type: "geojson", data: empty() });
    m.addLayer({
      id: "trip-dots",
      type: "circle",
      source: "trip-stations",
      paint: {
        "circle-color": "#fffefa",
        "circle-radius": 4,
        "circle-stroke-color": ["get", "color"],
        "circle-stroke-width": 2.3,
      },
    });
    m.addLayer({
      id: "trip-entrance",
      type: "symbol",
      source: "trip-stations",
      filter: ["has", "name"],
      layout: {
        "text-field": ["get", "name"],
        "text-font": font,
        "text-size": 12,
        "text-anchor": "top",
        "text-offset": [0, 0.7],
        "text-allow-overlap": true,
      },
      paint: { "text-color": "#84371c", "text-halo-color": "#fffefa", "text-halo-width": 2 },
    });
  }
  get w() {
    return this.el.clientWidth;
  }
  destroy() {
    this.observer.disconnect();
    this.native.remove();
  }
  fit(points, close = false) {
    if (!points.length) return;
    const b = boundsOf(points);
    const same = b.getNorth() === b.getSouth() && b.getEast() === b.getWest();
    if (same) {
      this.native.easeTo({ center: points[0], zoom: 14.5, duration: 0 });
      return;
    }
    const side = Math.min(100, this.w * 0.12),
      top = Math.min(100, this.el.clientHeight * 0.18),
      bottom = Math.min(close ? 70 : 150, this.el.clientHeight * 0.26);
    this.native.fitBounds(b, {
      padding: { left: side, right: side, top, bottom },
      maxZoom: close ? 16.3 : 15.7,
      duration: 0,
      bearing: this.native.getBearing(),
      pitch: this.native.getPitch(),
    });
  }
  setCovered(value) {
    for (const id of ["cover-outer", "cover-line"])
      this.native.setLayoutProperty(
        id,
        "visibility",
        value ? "visible" : "none",
      );
  }
  setMode(mode, visible) {
    if (visible) this.enabled.add(mode);
    else this.enabled.delete(mode);
    for (const l of this.layers)
      if (l.mode === mode)
        this.native.setLayoutProperty(
          l.id,
          "visibility",
          visible ? "visible" : "none",
        );
  }
  locateLine(id) {
    const l = this.lines.get(id);
    if (!l) return;
    this.fit(
      l.paths ? l.paths.flatMap((k) => this.rail.shapes[k]) : l.shape,
      true,
    );
  }
  focusLine(id) {
    const l = this.lines.get(id),
      m = this.native;
    if (l) this.setMode(l.category, true);
    const paths = l
      ? l.paths
        ? l.paths.map((k) => this.rail.shapes[k])
        : [l.shape]
      : [];
    m.getSource("focused-line").setData(
      collection(paths.map((p) => line(p, { color: lineColor(l) }))),
    );
    const route = ["==", ["get", "route"], id];
    const station = [
      "in",
      "|" + id + "|",
      ["concat", "|", ["get", "routes"], "|"],
    ];
    for (const layer of this.layers) {
      const type = m.getLayer(layer.id).type;
      if (type === "line") {
        const original = layer.id.endsWith("-case")
          ? 1
          : isBus(layer.mode)
            ? 0.66
            : 0.95;
        m.setPaintProperty(
          layer.id,
          "line-opacity",
          l ? ["case", route, 1, isBus(layer.mode) ? 0.16 : 0.28] : original,
        );
      } else if (type === "circle") {
        const opacity = l
          ? ["case", station, 1, isBus(layer.mode) ? 0.3 : 0.5]
          : 1;
        m.setPaintProperty(layer.id, "circle-opacity", opacity);
        m.setPaintProperty(layer.id, "circle-stroke-opacity", opacity);
        m.setPaintProperty(
          layer.id,
          "circle-stroke-color",
          l
            ? ["case", station, lineColor(l), ["get", "color"]]
            : ["get", "color"],
        );
      } else if (type === "symbol") {
        const isStation = layer.id.endsWith("-names"),
          test = isStation ? station : route;
        m.setPaintProperty(
          layer.id,
          "text-opacity",
          l ? ["case", test, 1, isStation ? 0.59 : 0.34] : 1,
        );
        if (isStation)
          m.setLayoutProperty(
            layer.id,
            "symbol-sort-key",
            l ? ["case", test, 0, 2] : layer.mode === "MRT" ? 0 : 1,
          );
      }
    }
  }
  set3D(on) {
    for (const id of ["buildings-0", "buildings-1"])
      this.native.setLayoutProperty(id, "visibility", on ? "visible" : "none");
    this.native.easeTo({
      pitch: on ? 52 : 0,
      bearing: on ? -17 : 0,
      duration: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? 0
        : 520,
    });
  }
  stopAt(x, y) {
    const ids = this.layers
      .filter((l) => l.id.endsWith("-stops") && this.enabled.has(l.mode))
      .map((l) => l.id);
    if (!ids.length) return null;
    const result = this.native.queryRenderedFeatures(
      [
        [x - 7, y - 7],
        [x + 7, y + 7],
      ],
      { layers: ids },
    )[0];
    if (!result) return null;
    const { name, mode, codes } = result.properties;
    return {
      name,
      ...unproject(result.geometry.coordinates),
      service: modeName(mode) + " · " + codes,
    };
  }
  setTrip(home, dest, journey, routing, walks = [], accessOnly = null, morning = null) {
    this.route = [];
    const stops = [];
    const nodes = this.rail.graph.nodes;
    const add = (kind, points, color) => {
      if (points.length >= 2) this.route.push({ kind, points, color });
    };
    const walkTo = (station, entry) => {
      const entrance = entry?.entrance;
      const color = "#bd572e";
      if (entrance) {
        add("walk", entry.shape, color);
        stops.push(point(project(entrance), { color, name: "Entrance " + entrance.ref }));
      } else {
        const shape = entry?.shape ?? [];
        // The fallback may start on the routed street, beyond the sample pin.
        const start = entry?.entranceUnverified && shape.length ? [] : [project(home)];
        add("walk", [...start, ...shape, project(station)], color);
      }
    };
    if (home && accessOnly) {
      const station = nodes[accessOnly.stationId];
      walkTo(station, accessOnly);
      if (!accessOnly.entrance) stops.push(point(project(station), { color: "#bc552d" }));
    } else if (home && morning?.example) {
      // Timetable legs have verified boarding/alighting stops, not street or track geometry.
      const { example, stops: locations } = morning;
      let last = project(home);
      for (const leg of example.legs) {
        const from = locations[leg.from], to = locations[leg.to];
        const a = project(from), b = project(to);
        if (last[0] !== a[0] || last[1] !== a[1]) add("walk", [last, a], "#566b5c");
        const service = this.rail.lines.find(l => l.shortName === leg.line);
        const color = service ? lineColor(service) : "#287268";
        add("estimated-ride", [a, b], color);
        stops.push(point(a, { color, name: from.name }), point(b, { color, name: to.name }));
        last = b;
      }
      add("walk", [last, project(dest)], "#566b5c");
    } else if (home && journey && !morning) {
      let id = journey.boardStationId;
      if (!id) add("walk", [project(home), project(dest)], "#566b5c");
      else {
        walkTo(
          nodes[id],
          walks.find((w) => w.ids.includes(id)),
        );
        let step;
        while ((step = routing.prev.get(id))) {
          const a = nodes[id],
            b = nodes[step.node],
            start = project(a),
            end = project(b),
            l = this.lines.get(a.route);
          if (step.type === "ride") {
            const shape = a.shape ? this.rail.shapes[a.shape] : l?.shape;
            const segment = rideShape(shape, start, end);
            add(
              segment.approximate ? "estimated-ride" : "ride",
              segment.points,
              l ? lineColor(l) : "#287268",
            );
            stops.push(
              point(start, { color: l ? lineColor(l) : "#287268" }),
              point(end, { color: l ? lineColor(l) : "#287268" }),
            );
          } else add("walk", [start, end], "#566b5c");
          id = step.node;
        }
        add("walk", [project(nodes[id]), project(dest)], "#566b5c");
      }
    }
    this.native
      .getSource("journey")
      .setData(
        collection(
          this.route.map((r) =>
            line(r.points, { kind: r.kind, color: r.color }),
          ),
        ),
      );
    this.native.getSource("trip-stations").setData(collection(stops));
  }
}
