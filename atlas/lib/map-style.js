import { tidy } from "./places.js";
const font = ["Noto Sans Regular"];
const base = "#f2f3f1";
const feature = (geometry, properties = {}) => ({
  type: "Feature",
  geometry,
  properties,
});
export const collection = (features) => ({
  type: "FeatureCollection",
  features,
});
export const point = (coordinates, properties) =>
  feature({ type: "Point", coordinates }, properties);
export const line = (coordinates, properties) =>
  feature({ type: "LineString", coordinates }, properties);
const label = ["coalesce", ["get", "name:en"], ["get", "name"], ""];
const colors = {
  MRT: "#267953",
  LRT: "#bf4a65",
  MRL: "#7ca333",
  BRT: "#136352",
  bus: "#478ea4",
  feeder: "#247e9a",
};
export function modeName(mode) {
  return (
    { MRL: "Monorail", bus: "City bus", feeder: "Feeder bus" }[mode] || mode
  );
}
export function isBus(mode) {
  return mode === "bus" || mode === "feeder";
}
export const busOpacity = ["interpolate", ["linear"], ["zoom"], 11, 0.16, 14, 0.62];
export function lineColor(l) {
  return isBus(l.category) ? colors[l.category] : l.color;
}
const zWidth = (a, b, c) => [
  "interpolate",
  ["linear"],
  ["zoom"],
  9,
  a,
  14,
  b,
  18,
  c,
];
export function basemap(coverage) {
  const sources = {},
    layers = [
      { id: "paper", type: "background", paint: { "background-color": base } },
    ];
  const origin = location.origin;
  function tiles(id, bounds, minzoom, maxzoom) {
    sources[id] = {
      type: "vector",
      tiles: [origin + "/assets/tiles/{z}/{x}/{y}.pbf"],
      bounds,
      minzoom,
      maxzoom,
    };
    function layer(name, type, sourceLayer, paint, options = {}) {
      layers.push({
        id: id + "-" + name,
        type,
        source: id,
        "source-layer": sourceLayer,
        paint,
        ...options,
      });
    }
    const match = (...k) => ["match", ["get", "class"], k, true, false];
    layer("park", "fill", "park", { "fill-color": "#e2e5e1" });
    layer(
      "green",
      "fill",
      "landcover",
      { "fill-color": "#e6e8e4" },
      { filter: match("grass", "wood", "farmland", "meadow") },
    );
    layer(
      "gardens",
      "fill",
      "landuse",
      { "fill-color": "#e0e4e0" },
      {
        filter: match(
          "park",
          "recreation_ground",
          "cemetery",
          "grass",
          "garden",
          "village_green",
          "golf_course",
        ),
      },
    );
    layer("water", "fill", "water", { "fill-color": "#cedfe2" });
    layer("river", "line", "waterway", {
      "line-color": "#bfd5d9",
      "line-width": zWidth(0.6, 2.2, 6),
    });
    layer("footprints", "fill", "building", { "fill-color": "#e1e3e0" });
    const road = (name, filter, color, width) =>
      layer(
        name,
        "line",
        "transportation",
        { "line-color": color, "line-width": width },
        { filter, layout: { "line-join": "round", "line-cap": "round" } },
      );
    road("path", match("path", "track"), "#faf9f1", zWidth(0.2, 0.8, 2));
    road(
      "street",
      match("service", "minor", "tertiary", "secondary"),
      "#fffef8",
      zWidth(0.5, 3.3, 11),
    );
    road(
      "artery-casing",
      match("primary", "trunk", "motorway"),
      "#deded6",
      zWidth(1, 6.7, 20),
    );
    road(
      "artery",
      match("primary", "trunk", "motorway"),
      "#ffffff",
      zWidth(0.65, 5.4, 17),
    );
  }
  tiles("region", coverage.region, 8, 12);
  coverage.detail.forEach((b, i) => {
    const id = "detail" + i;
    const [w, s, e, n] = b;
    sources[id + "-extent"] = {
      type: "geojson",
      data: feature({
        type: "Polygon",
        coordinates: [
          [
            [w, s],
            [e, s],
            [e, n],
            [w, n],
            [w, s],
          ],
        ],
      }),
    };
    layers.push({
      id: id + "-paper",
      source: id + "-extent",
      type: "fill",
      minzoom: 13,
      paint: { "fill-color": base },
    });
    tiles(id, b, 13, 14);
  });
  // Keep all buildings in the same 3D pass, above the flat cartography.
  coverage.detail.forEach((b, i) =>
    layers.push({
      id: "buildings-" + i,
      type: "fill-extrusion",
      source: "detail" + i,
      "source-layer": "building",
      minzoom: 13,
      layout: { visibility: "none" },
      paint: {
        "fill-extrusion-color": [
          "interpolate",
          ["linear"],
          ["coalesce", ["get", "render_height"], 6],
          0,
          "#e4e6d8",
          40,
          "#d2d8c9",
          150,
          "#b8c4ba",
          350,
          "#a9b9ae",
        ],
        "fill-extrusion-height": ["coalesce", ["get", "render_height"], 6],
        "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
        "fill-extrusion-opacity": 0.9,
      },
    }),
  );
  function roadLabels(id, minzoom, maxzoom = 24) {
    layers.push({
      id: id + "-labels",
      source: id,
      "source-layer": "transportation_name",
      type: "symbol",
      minzoom,
      maxzoom,
      layout: {
        "symbol-placement": "line",
        "symbol-spacing": 320,
        "text-field": label,
        "text-font": font,
        "text-size": 10,
        "text-max-angle": 26,
      },
      paint: {
        "text-color": "#8e9289",
        "text-halo-color": "#f8f8f0",
        "text-halo-width": 1.6,
      },
    });
  }
  roadLabels("region", 11, 13);
  coverage.detail.forEach((_, i) => roadLabels("detail" + i, 13.5));
  layers.push({
    id: "town-names",
    type: "symbol",
    source: "region",
    "source-layer": "place",
    maxzoom: 13,
    filter: [
      "match",
      ["get", "class"],
      ["city", "town", "suburb"],
      true,
      false,
    ],
    layout: {
      "text-font": font,
      "text-size": ["match", ["get", "class"], "city", 20, "town", 15, 12],
      "symbol-sort-key": ["coalesce", ["get", "rank"], 20],
      "text-field": label,
    },
    paint: {
      "text-color": "#333b38",
      "text-halo-color": "#f6f7ed",
      "text-halo-width": 2,
    },
  });
  return {
    version: 8,
    glyphs: origin + "/assets/font/{range}.pbf?face={fontstack}",
    light: { anchor: "viewport", position: [1.45, 200, 32], intensity: 0.55 },
    sources,
    layers,
  };
}
export function transitLayers(map, network) {
  const groups = ["bus", "feeder", "LRT", "MRL", "BRT", "MRT"];
  const lineLookup = new Map(network.lines.map((l) => [l.id, l]));
  const tracks = network.lines.map((l) => {
    const paths = l.paths ? l.paths.map((id) => network.shapes[id]) : [l.shape];
    return feature(
      { type: "MultiLineString", coordinates: paths },
      {
        route: l.id,
        mode: l.category,
        code: l.shortName,
        title: l.name
          .replace(/ Line$/, "")
          .replace(/^KL Monorail$/, "Monorail"),
        color: lineColor(l),
      },
    );
  });
  const stationMap = new Map();
  for (const n of Object.values(network.graph.nodes)) {
    const l = lineLookup.get(n.route);
    if (!l) continue;
    const key = [n.lng.toFixed(4), n.lat.toFixed(4), l.category].join("/");
    let s = stationMap.get(key);
    if (!s) {
      s = {
        name: tidy(n.name),
        ids: [],
        codes: [],
        mode: l.category,
        color: lineColor(l),
        lng: n.lng,
        lat: n.lat,
      };
      stationMap.set(key, s);
    }
    if (!s.ids.includes(l.id)) {
      s.ids.push(l.id);
      s.codes.push(l.shortName);
    }
  }
  map.addSource("tracks", {
    type: "geojson",
    data: collection(tracks),
    tolerance: 0.45,
  });
  map.addSource("stops", {
    type: "geojson",
    data: collection(
      [...stationMap.values()].map((s) =>
        point([s.lng, s.lat], {
          name: s.name,
          mode: s.mode,
          color: s.color,
          routes: s.ids.join("|"),
          codes: s.codes.join(" · "),
        }),
      ),
    ),
  });
  const layers = [];
  for (const mode of groups) {
    const bus = isBus(mode),
      filter = ["==", ["get", "mode"], mode];
    const add = (suffix, type, source, paint, options = {}) => {
      const id = mode + "-" + suffix;
      map.addLayer({ id, type, source, filter, paint, ...options });
      layers.push({ id, mode });
    };
    const stroke = { "line-cap": "round", "line-join": "round" };
    if (!bus)
      add(
        "case",
        "line",
        "tracks",
        { "line-color": "#fffdf4", "line-width": zWidth(3, 7, 9) },
        { layout: stroke },
      );
    add(
      "track",
      "line",
      "tracks",
      {
        "line-color": ["get", "color"],
        "line-width": bus ? zWidth(0.7, 1.65, 3) : zWidth(1.6, 4, 5),
        "line-opacity": bus ? busOpacity : 1,
        ...(bus ? { "line-dasharray": [2, 2.6] } : {}),
      },
      { layout: stroke },
    );
  }
  for (const mode of groups.filter((m) => !isBus(m))) {
    const id = mode + "-line-name";
    map.addLayer({
      id,
      type: "symbol",
      source: "tracks",
      minzoom: 12,
      filter: ["==", ["get", "mode"], mode],
      layout: {
        "symbol-placement": "line",
        "symbol-spacing": 495,
        "text-field": ["get", "title"],
        "text-font": font,
        "text-size": 10.5,
        "text-offset": [0, -0.85],
        "text-max-angle": 24,
      },
      paint: {
        "text-color": ["get", "color"],
        "text-halo-color": "#fffef7",
        "text-halo-width": 2,
      },
    });
    layers.push({ id, mode });
  }
  for (const mode of groups) {
    const bus = isBus(mode),
      filter = ["==", ["get", "mode"], mode];
    const dotId = mode + "-stops",
      labelId = mode + "-names";
    map.addLayer({
      id: dotId,
      type: "circle",
      source: "stops",
      minzoom: bus ? 14 : 8,
      filter,
      paint: {
        "circle-color": bus ? "#ecf6f5" : "#fffefa",
        "circle-radius": bus ? zWidth(0.7, 1.85, 3.4) : zWidth(1.4, 3.25, 5),
        "circle-stroke-color": ["get", "color"],
        "circle-stroke-width": bus ? 1.1 : 1.9,
      },
    });
    layers.push({ id: dotId, mode });
    map.addLayer({
      id: labelId,
      type: "symbol",
      source: "stops",
      minzoom: bus ? 16 : 12.05,
      filter,
      layout: {
        "text-field": ["get", "name"],
        "text-font": font,
        "text-size": bus ? 10 : 12,
        "text-variable-anchor": ["top", "bottom", "left", "right"],
        "text-radial-offset": 0.65,
        "text-max-width": 11,
        "symbol-sort-key": mode === "MRT" ? 0 : 1,
      },
      paint: {
        "text-color": bus ? "#456b73" : "#365446",
        "text-halo-color": "#fffef4",
        "text-halo-width": 2,
      },
    });
    layers.push({ id: labelId, mode });
  }
  return layers;
}
