import { useEffect, useState } from "react";
import { areaSeeds, gridFeatures } from "../../lib/travelTime";
import { MAX_TRAVEL_TIME } from "../lib/model";

const empty = { type: "FeatureCollection", features: [] };

export function TravelArea({ map, graph, routing, limit, enabled }) {
  const [finished, setFinished] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!map) return;
    const source = map.native.getSource("commute-area");
    source.setData(empty);
    let active = true;
    const worker = new Worker(new URL("../lib/reach.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }) => {
      if (!active) return;
      source.setData(gridFeatures(data.grid, data.values));
      setFinished({ routing, attempt, error: false });
      worker.terminate();
    };
    worker.onerror = () => {
      if (active) setFinished({ routing, attempt, error: true });
      worker.terminate();
    };
    worker.postMessage({ seeds: areaSeeds(graph, routing, MAX_TRAVEL_TIME, true), maxMinutes: MAX_TRAVEL_TIME });
    return () => {
      active = false;
      worker.terminate();
    };
  }, [map, graph, routing, attempt]);

  useEffect(() => {
    if (!map) return;
    map.native.setFilter("commute-area-fill", ["<=", ["get", "m"], limit]);
    map.native.setLayoutProperty("commute-area-fill", "visibility", enabled ? "visible" : "none");
  }, [map, limit, enabled]);

  const done = finished?.routing === routing && finished.attempt === attempt;
  if (!enabled || (done && !finished.error)) return null;
  return <small className="areaStatus" role="status">
    {done
      ? <button onClick={() => setAttempt(n => n + 1)}>Commute area unavailable · Retry</button>
      : "Drawing commute area…"}
  </small>;
}
