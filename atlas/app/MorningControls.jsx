import { useEffect, useState } from "react";
import { departureLabel } from "../lib/morning";
import { morningPlaces } from "../lib/morning-places";
import { Icon } from "./Icon";

export function useMorningSnapshot(enabled) {
  const [snapshot, setSnapshot] = useState(null);
  const [failure, setFailure] = useState(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled || snapshot) return;
    const controller = new AbortController();
    const load = async name => {
      const r = await fetch("/assets/" + name + ".json", { signal: controller.signal });
      if (!r.ok) throw Error("Missing morning data");
      return r.json();
    };
    Promise.all([load("morning-commutes"), load("morning-trips")]).then(([times, trips]) => {
      if (times.serviceDate !== trips.serviceDate) throw Error("Morning dates differ");
      if (!controller.signal.aborted) setSnapshot({ times, trips });
    }).catch(() => { if (!controller.signal.aborted) setFailure(attempt); });
    return () => controller.abort();
  }, [enabled, snapshot, attempt]);
  return { snapshot, failed: failure === attempt, retry: () => setAttempt(n => n + 1) };
}

export function MorningControls({ place, frame, onPlace, onFrame, snapshot }) {
  const times = snapshot?.times;
  const start = times?.firstDeparture ?? "07:30";
  const minuteCount = times ? times.destinations[0].homes.find(h => h.pilot.status === "modelled").pilot.seconds.length : 31;
  return <div className="morning-picks">
    <label className="morning-place"><Icon name="pin" /><span>COMMUTE TO
      <select aria-label="Morning workplace" value={place.id} onChange={e => onPlace(e.target.value)}>
        {morningPlaces.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select></span></label>
    <label className="leave-at"><span><Icon name="clock" /> Leave home at</span>
      <select value={frame} onChange={e => onFrame(Number(e.target.value))}>
        <option value={0}>{start}–{times?.lastDeparture ?? "08:00"} · whole window</option>
        {Array.from({ length: minuteCount }, (_, i) =>
          <option key={i} value={i + 1}>{departureLabel(start, i)} MYT</option>)}
      </select></label>
  </div>;
}
