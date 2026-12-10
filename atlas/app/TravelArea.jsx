import { useEffect, useRef, useState } from "react";
import { AREA_COLORS, areaSeeds, gridFeatures } from "../../lib/travelTime";
import { morningPlaces } from "../lib/morning-places";
import { MAX_TRAVEL_TIME } from "../lib/model";

async function loadMorningArea(id, signal, serviceDate) {
  const base = "/assets/morning-area/";
  const [meta, data] = await Promise.all([fetch(base + "grid.json", { signal }), fetch(base + id + ".bin", { signal })]);
  if (!meta.ok || !data.ok) throw Error("Missing travel-time area");
  const grid = await meta.json(), values = new Uint8Array(await data.arrayBuffer());
  const measured = grid.destinations.find(p => p.id === id), workplace = morningPlaces.find(p => p.id === id);
  if (grid.version !== 1 || grid.serviceDate !== serviceDate ||
      !measured || measured.lng !== workplace.lng || measured.lat !== workplace.lat ||
      values.length !== grid.cols * grid.rows * grid.frames) throw Error("Incompatible travel-time area");
  return { grid, values };
}

const empty = { type: "FeatureCollection", features: [] };
export function TravelArea({ map, graph, routing, morningId, frame, limit, serviceDate }) {
  const [enabled, setEnabled] = useState(true);
  const [ready, setReady] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const cache = useRef(new Map());
  const key = morningId ?? routing;
  useEffect(() => {
    if (!map) return;
    const controller = new AbortController();
    let worker;
    const finish = payload => { if (!controller.signal.aborted) setReady({ key, ...payload }); };
    if (morningId) {
      const cached = cache.current.get(morningId);
      if (cached) finish(cached);
      else loadMorningArea(morningId, controller.signal, serviceDate).then(area => {
        if (!controller.signal.aborted) { cache.current.set(morningId, area); finish(area); }
      }).catch(() => finish({ error: true }));
    } else {
      worker = new Worker(new URL("../lib/reach.worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = e => { finish(e.data); worker.terminate(); };
      worker.onerror = () => { finish({ error: true }); worker.terminate(); };
      worker.postMessage({ seeds: areaSeeds(graph, routing, MAX_TRAVEL_TIME, true), maxMinutes: MAX_TRAVEL_TIME });
    }
    return () => { controller.abort(); worker?.terminate(); };
  }, [map, graph, routing, key, morningId, attempt, serviceDate]);

  const active = ready?.key === key ? ready : null;
  useEffect(() => {
    if (!map) return;
    const source = map.native.getSource("commute-area");
    if (!active?.grid) { source.setData(empty); return; }
    const { grid, values } = active;
    const count = grid.cols * grid.rows, start = morningId ? frame * count : 0;
    source.setData(gridFeatures(grid, values.subarray(start, start + count)));
  }, [map, active, morningId, frame]);
  useEffect(() => {
    if (map) {
      map.native.setFilter("commute-area-fill", ["<=", ["get", "m"], limit]);
      map.native.setLayoutProperty("commute-area-fill", "visibility", enabled ? "visible" : "none");
    }
  }, [map, limit, enabled]);

  return <div className="reach-key">
    <button type="button" aria-label="Travel-time colours" aria-pressed={enabled} onClick={() => setEnabled(!enabled)}
      title="Show or hide the estimated travel-time area">
      <span className="reach-key-title">Travel-time colours <i aria-hidden>{enabled ? "✓" : "+"}</i></span>
      {enabled && <><span aria-hidden className="reach-gradient" style={{ background: `linear-gradient(to right, ${AREA_COLORS.green}, ${AREA_COLORS.amber} 33%, ${AREA_COLORS.red} 67%, ${AREA_COLORS.deepRed})` }}/>
        <span className="reach-scale"><span>15</span><span>40</span><span>65</span><span>90 min</span></span></>}
    </button>
    {enabled && (!active || active.error) && <small role="status">{active?.error
      ? <button onClick={() => setAttempt(n => n + 1)}>Area unavailable · Retry</button>
      : "Loading area…"}</small>}
  </div>;
}
