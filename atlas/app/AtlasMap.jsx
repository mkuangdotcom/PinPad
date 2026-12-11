import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Marker } from "maplibre-gl";
import { CityMap, project } from "../lib/city-map";
import { modeName, lineColor } from "../lib/map-style";
import { initialDestination } from "../lib/model";
import { shelter } from "../lib/places";
import { Icon } from "./Icon";

import { TravelArea } from "./TravelArea";
import { LineOptions, modes, captions } from "./LineOptions";
import { rentalPrice } from "./RentalDetails";
export default function AtlasMap({
  data,
  routing,
  limit,
  showArea,
  matches,
  selected,
  destination,
  filters,
  accessOnly,
  picking,
  onPick,
  onCancelPick,
  onSearch,
  onSelect,
  onLine,
  children,
}) {
  const container = useRef(null);
  const layersButton = useRef(null);
  const [map, setMap] = useState(null);
  const [failed, setFailed] = useState(false);
  const [covered, setCovered] = useState(false);
  const [threeD, setThreeD] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const [hidden, setHidden] = useState([]);
  const [stop, setStop] = useState(null);
  const [centre, setCentre] = useState([101.7086, 3.1554]);
  const selectedLine = data.lines.get(filters.line);
  const picked = useEffectEvent(onPick);
  const chooseHome = useEffectEvent(onSelect);
  const openSearch = useEffectEvent(onSearch);
  const clicked = useEffectEvent((city, e) => {
    if (picking) {
      picked({ ...e.lngLat, name: "Pinned location" });
      setStop(null);
      return;
    }
    setStop(city.stopAt(e.point.x, e.point.y));
  });
  useEffect(() => {
    let active = true,
      city;
    async function initialize() {
      city = new CityMap(container.current, data.coverage, data.network);
      await city.ready;
      if (!active) return;
      setMap(city);
      city.native.on("click", (e) => clicked(city, e));
      city.native.on("movestart", () => setStop(null));
      city.native.on("moveend", () =>
        setCentre(city.native.getCenter().toArray()),
      );
    }
    initialize().catch(() => {
      if (active) setFailed(true);
    });
    return () => {
      active = false;
      city?.destroy();
    };
  }, [data]);

  useEffect(() => {
    if (!map) return;
    for (const mode of modes)
      map.setMode(
        mode,
        !hidden.includes(mode) || mode === selectedLine?.category,
      );
    map.focusLine(filters.line);
  }, [map, filters.line, selectedLine, hidden]);
  const frameLine = useEffectEvent((city, line) => {
    if (!line) return;
    if (!matches.length) {
      city.locateLine(line);
      return;
    }
    const points = matches.flatMap((r) =>
      r.access
        ? [project(r.home), project(r.access.entrance ?? r.access.station)]
        : [project(r.home)],
    );
    city.fit(points, true);
  });
  useEffect(() => {
    if (map) map.setCovered(covered);
  }, [map, covered]);
  useEffect(() => {
    if (map) map.set3D(threeD);
  }, [map, threeD]);
  useEffect(() => {
    if (!map) return;
    map.setTrip(
      selected?.home,
      destination,
      selected?.trip,
      routing.routing,
      data.walks.get(selected?.home.id) || [],
      accessOnly ? selected?.access : null,
    );
  }, [map, selected, destination, routing, data, accessOnly]);

  const revealSelection = useEffectEvent((city) => {
    if (!selected) return;
    if (accessOnly && selected.access) {
      city.fit(
        [
          project(selected.home),
          ...selected.access.shape,
          project(selected.access.entrance ?? selected.access.station),
        ],
        true,
      );
      return;
    }
    const pixel = city.native.project(project(selected.home));
    const canvas = city.native.getCanvas();
    if (
      pixel.x < 40 ||
      pixel.y < 40 ||
      pixel.x > canvas.clientWidth - 40 ||
      pixel.y > canvas.clientHeight - 45
    ) {
      city.fit([project(selected.home), project(destination)]);
    }
  });
  useEffect(() => {
    if (map && selected?.home.id) revealSelection(map);
  }, [map, selected?.home.id, accessOnly]);

  useEffect(() => {
    if (!map) return;
    const pins = matches.map(({ home }) => {
      const wrap = document.createElement("div"),
        button = document.createElement("button");
      button.className =
        "pin" + (home.id === selected?.home.id ? " selected" : "");
      button.textContent = rentalPrice(home, true);
      const label = [home.name, rentalPrice(home), home.priceBasis].filter(Boolean).join(" · ");
      button.setAttribute("aria-label", label);
      if (home.source) button.title = label;
      button.setAttribute(
        "aria-pressed",
        String(home.id === selected?.home.id),
      );
      button.onclick = (e) => {
        e.stopPropagation();
        chooseHome(home.id);
      };
      wrap.append(button);
      const marker = new Marker({ element: wrap })
        .setLngLat(project(home))
        .addTo(map.native);
      const width = home.kind === "listing" ? Math.max(77, button.offsetWidth + 12) : 77;
      return { home, marker, button, width };
    });
    function declutter() {
      const placed = [];
      for (const { home, button, width } of [...pins].sort(
        (a, b) =>
          Number(b.home.id === selected?.home.id) -
          Number(a.home.id === selected?.home.id),
      )) {
        const p = map.native.project(project(home));
        const dot = placed.some(
          (q) => Math.abs(p.x - q.x) < (width + q.width) / 2 && Math.abs(p.y - q.y) < 30,
        );
        button.classList.toggle("dot", dot);
        if (!dot) placed.push({ x: p.x, y: p.y, width });
      }
    }
    declutter();
    map.native.on("move", declutter);
    return () => {
      map.native.off("move", declutter);
      pins.forEach((p) => p.marker.remove());
    };
  }, [map, matches, selected?.home.id]);

  const previousDest = useRef(initialDestination);
  useEffect(() => {
    if (!map) return;
    if (previousDest.current !== destination)
      map.native.easeTo({ center: project(destination), duration: 0 });
    previousDest.current = destination;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "destination";
    button.setAttribute("aria-label", "Change destination, " + destination.name);
    const marker = new Marker({ element: button, draggable: true, anchor: "bottom" })
      .setLngLat(project(destination))
      .addTo(map.native);
    let moved = false;
    marker.on("dragstart", () => {
      moved = true;
    });
    marker.on("dragend", () =>
      picked({ ...marker.getLngLat(), name: "Pinned location" }),
    );
    button.onclick = (e) => {
      e.stopPropagation();
      if (!moved) openSearch();
    };
    return () => marker.remove();
  }, [map, destination]);

  // A link with a selected line opens on its rentals after positioning the destination.
  useEffect(() => {
    if (map && filters.line) frameLine(map, filters.line);
  }, [map, filters.line]);

  function fit() {
    if (selected) map.fit([project(selected.home), project(destination)]);
    else
      map.fit([...matches.map((r) => project(r.home)), project(destination)]);
  }
  function closeLayers() {
    setLayersOpen(false);
    layersButton.current?.focus();
  }
  return (
    <section
      id="map"
      aria-label="Interactive Kuala Lumpur rental map"
      className={picking ? "picking" : ""}
      onKeyDown={(e) => {
        if (
          picking &&
          e.key === "Enter" &&
          container.current?.contains(e.target) &&
          map
        ) {
          e.preventDefault();
          onPick({ ...map.native.getCenter(), name: "Pinned location" });
        }
        if (e.key === "Escape") {
          if (layersOpen) closeLayers();
          setStop(null);
          if (picking) onCancelPick();
        }
      }}
    >
      <div id="base" ref={container} />
      {failed && (
        <p className="mapOffline" role="status">
          The map could not open. Browse rentals and set a destination in the
          sidebar.
        </p>
      )}
      <div className="mapHead">
        <div className="mapLocation">
          <div className="mapTitle">
            <small>
              {centre[1].toFixed(3)}° N · {centre[0].toFixed(3)}° E
            </small>
            <strong>Kuala Lumpur</strong>
          </div>
          <button
            className="mapPill"
            ref={layersButton}
            aria-expanded={layersOpen}
            aria-controls="transitLayers"
            onClick={() => setLayersOpen(!layersOpen)}
          >
            <Icon name="layers" />
            Transit layers
            <Icon name="down" />
          </button>
          {selectedLine && (
            <div id="focusedTools">
              <button
                className="mapPill"
                id="lineFocus"
                aria-label="Clear line filter"
                onClick={() => onLine("")}
              >
                {selectedLine.name} · {filters.walk ?? 15} min walk{" "}
                <Icon name="x" />
              </button>
              <button
                id="fitLine"
                aria-label="Fit entire selected line"
                onClick={() => map?.locateLine(filters.line)}
              >
                <Icon name="fit" />
              </button>
            </div>
          )}
        </div>
        {layersOpen && (
          <div id="transitLayers" className="atlasLayers">
            <div className="panelHead">
              <h2>Transit layers</h2>
              <button
                className="iconButton"
                aria-label="Close transit layers"
                onClick={closeLayers}
              >
                <Icon name="x" />
              </button>
            </div>
            <div className="layerOptions">
              {modes.map((mode) => (
                <label key={mode}>
                  <input
                    type="checkbox"
                    checked={
                      !hidden.includes(mode) || selectedLine?.category === mode
                    }
                    disabled={selectedLine?.category === mode}
                    onChange={() =>
                      setHidden(
                        hidden.includes(mode)
                          ? hidden.filter((m) => m !== mode)
                          : [...hidden, mode],
                      )
                    }
                  />
                  {captions[mode] || mode}
                </label>
              ))}
            </div>
            <label className="layerLine">
              Filter by line
              <span className="layerSelect">
                <select
                  value={filters.line}
                  onChange={(e) => {
                    onLine(e.target.value);
                    closeLayers();
                  }}
                >
                  <LineOptions lines={data.network.lines} />
                </select>
                <Icon name="down" />
              </span>
            </label>
          </div>
        )}
        <div className="coverGroup">
          <button
            id="covered"
            role="switch"
            aria-checked={covered}
            onClick={() => setCovered(!covered)}
          >
            <Icon name="umbrella" />
            Covered Walks <span className="switch" />
          </button>
          <TravelArea map={map} graph={data.graph} routing={routing.routing} limit={limit} enabled={showArea} />
          {covered && (
            <div id="coverNote">
              Sample KLCC paths · Other coverage unknown{" "}
              <button onClick={() => map?.fit(shelter.flat(), true)}>
                Locate
              </button>
            </div>
          )}
        </div>
      </div>
      {picking && (
        <div id="pickHint" role="status">
          <Icon name="cross" />
          Click the map to set your destination
          <button onClick={onCancelPick}>Cancel</button>
        </div>
      )}
      {stop && !picking && (
        <div id="stopInfo">
          <button
            className="stopClose"
            aria-label="Close station"
            onClick={() => setStop(null)}
          >
            <Icon name="x" />
          </button>
          <strong>{stop.name}</strong>
          <small>{stop.service}</small>
          <button
            onClick={() => {
              onPick(stop);
              setStop(null);
            }}
          >
            Use as destination
          </button>
        </div>
      )}
      {children}
      <div className="mapTools">
        <button
          id="threeD"
          aria-label="3D buildings"
          aria-pressed={threeD}
          onClick={() => setThreeD(!threeD)}
        >
          3D
        </button>
        <button
          aria-label="Fit rental and destination"
          onClick={() => map && fit()}
        >
          <Icon name="fit" />
        </button>
        <div>
          <button aria-label="Zoom in" onClick={() => map?.native.zoomIn()}>
            <Icon name="plus" />
          </button>
          <button aria-label="Zoom out" onClick={() => map?.native.zoomOut()}>
            <Icon name="minus" />
          </button>
        </div>
      </div>
      <div className="mapFoot">
        <span className="legend">
          {modes
            .filter((m) => !hidden.includes(m) || selectedLine?.category === m)
            .map((m) => (
              <span key={m}>
                <i
                  style={{
                    background: lineColor(
                      data.network.lines.find((l) => l.category === m),
                    ),
                  }}
                />
                {captions[m] || modeName(m)}
              </span>
            ))}
        </span>
        <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a>
      </div>
    </section>
  );
}
