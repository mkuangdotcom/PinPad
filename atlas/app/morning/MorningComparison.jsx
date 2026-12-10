"use client";
import { useEffect, useState } from "react";
import { departureLabel, departureStats } from "../../lib/morning";

function duration(seconds) {
  // Budgets are whole minutes. Rounding up preserves which side of the limit a trip is on.
  const whole = Math.ceil(seconds);
  return Math.floor(whole / 60) + "m " + String(whole % 60).padStart(2, "0") + "s";
}

export default function MorningComparison() {
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [destination, setDestination] = useState("klcc");
  const [minute, setMinute] = useState("all");
  const [limit, setLimit] = useState(30);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/assets/morning-commutes.json", { signal: controller.signal })
      .then(r => { if (!r.ok) throw Error(); return r.json(); })
      .then(setData)
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, []);
  if (failed) return <p role="alert">The morning results could not be loaded. Refresh to try again.</p>;
  if (!data) return <p role="status">Loading morning results…</p>;
  const place = data.destinations.find(d => d.id === destination);
  const rows = place.homes.map(home => {
    const pilot = home.pilot;
    const stats = pilot.status === "missing" ? null : departureStats(
      minute === "all" ? pilot.seconds.flat() : pilot.seconds[Number(minute)], limit * 60,
    );
    const medianFits = stats ? stats.medianSeconds !== null && stats.medianSeconds <= limit * 60 : null;
    const changed = medianFits !== null && home.baseline !== null && (home.baseline.seconds <= limit * 60) !== medianFits;
    return { ...home, stats, medianFits, changed };
  }).sort((a, b) => Number(b.changed) - Number(a.changed));
  const available = rows.filter(r => r.stats);
  const fit = available.filter(r => r.medianFits);
  const minuteCount = available[0]?.pilot.seconds.length ?? 0;
  return <>
    <div className="morning-controls">
      <label>Commute to
        <select value={destination} onChange={e => setDestination(e.target.value)}>
          {data.destinations.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      </label>
      <label>Leave home at
        <select value={minute} onChange={e => setMinute(e.target.value)}>
          <option value="all">Whole window · {data.firstDeparture}–{data.lastDeparture}</option>
          {Array.from({ length: minuteCount }, (_, i) =>
            <option key={i} value={i}>{departureLabel(data.firstDeparture, i * data.stepMinutes)} MYT</option>)}
        </select>
      </label>
      <label><span>Commute limit <output>{limit} min</output></span>
        <input aria-label="Commute limit" type="range" min="5" max={data.horizonMinutes} step="1"
          value={limit} onChange={e => setLimit(Number(e.target.value))} />
      </label>
    </div>
    <h2 aria-live="polite">{fit.length} of {available.length} rentals fit at the median</h2>
    <p className="morning-note">Each departure minute uses {data.drawsPerMinute} possible timetables.
      A journey counts if the fastest route on that timetable arrives within {limit} minutes.</p>
    <div className="morning-table" role="region" aria-label="Rental comparison" tabIndex={0}>
      <table>
        <thead><tr><th scope="col">Sample rental</th><th scope="col">Atlas estimate</th>
          <th scope="col">Timetable median</th><th scope="col">Within {limit} min</th></tr></thead>
        <tbody>{rows.map(({ home, name, baseline, pilot, stats, changed, medianFits }) => <tr key={home} className={changed ? "morning-change" : undefined}>
          <th scope="row">{name}{changed && <small>{medianFits ? "Within limit in pilot" : "Over limit in pilot"}</small>}{!stats && <small>{pilot.reason}</small>}</th>
          <td>{baseline ? duration(baseline.seconds) : "Unavailable"}</td>
          <td>{!stats ? "Unknown" : stats.medianSeconds === null ? "Over " + data.horizonMinutes + " min" : duration(stats.medianSeconds)}</td>
          <td>{stats ? <><strong>{(100 * stats.fits / stats.total).toFixed(1)}%</strong>
            <small>{stats.fits} of {stats.total}</small></> : "Unknown"}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </>;
}
