import { strict as assert } from "node:assert";
import { departureStats } from "../../atlas/lib/morning";
import type { Commute } from "../../lib/railGraph";

export const START_SECONDS = 7 * 3600 + 30 * 60;
export const MINUTES = 31;
export const LIMIT_SECONDS = 30 * 60;
export type Leg = { line: string; routeId: string; from: string; to: string; boardStop: string; alightStop: string; boardTime: number; rideSeconds: number; transferSeconds: number };
export type Journey = { seconds: number; firstWalk: number; finalWalk: number; legs: Leg[] };
export type Observation = { minute: number; draw: number; journey: Journey | null; r5Seconds: number | null };
export type Raw = {
  draws: number;
  missing: Record<string, string>;
  observations: (Observation & { home: string; destination: string })[];
};

export function components(minute: number, j: Journey) {
  let time = START_SECONDS + minute * 60 + j.firstWalk;
  let wait = 0, transfer = 0, ride = 0;
  for (const leg of j.legs) {
    const seconds = leg.boardTime - time - leg.transferSeconds;
    assert(seconds >= 60 && leg.rideSeconds >= 0 && leg.transferSeconds >= 0, "Infeasible connection");
    wait += seconds;
    transfer += leg.transferSeconds;
    ride += leg.rideSeconds;
    time = leg.boardTime + leg.rideSeconds;
  }
  assert.equal(time + j.finalWalk - START_SECONDS - minute * 60, j.seconds, "Journey legs disagree with total");
  return { firstWalk: j.firstWalk, wait, ride, transfer, finalWalk: j.finalWalk };
}

export function summarize(observations: Observation[], draws: number, missing?: string) {
  if (missing) {
    assert.equal(observations.length, 0);
    return { status: "missing" as const, reason: missing };
  }
  const ordered = [...observations].sort((a, b) => a.minute - b.minute || a.draw - b.draw);
  assert.equal(ordered.length, MINUTES * draws);
  const seconds: (number | null)[][] = [];
  const reachable: (Observation & { journey: Journey })[] = [];
  let sameSeconds = 0, sameEligibility = 0;
  ordered.forEach((o, i) => {
    assert.equal(o.minute, Math.floor(i / draws));
    assert.equal(o.draw, i % draws);
    if (!o.draw) seconds.push([]);
    if (o.journey) {
      assert(Number.isInteger(o.journey.seconds) && o.journey.seconds >= 0 && o.journey.seconds <= 5400);
      components(o.minute, o.journey);
      reachable.push({ ...o, journey: o.journey });
    }
    const value = o.journey?.seconds ?? null;
    if (o.r5Seconds === value) sameSeconds++;
    if ((value !== null && value <= LIMIT_SECONDS) === (o.r5Seconds !== null && o.r5Seconds <= LIMIT_SECONDS)) sameEligibility++;
    seconds[o.minute].push(value);
  });
  reachable.sort((a, b) => a.journey.seconds - b.journey.seconds);
  // A valid departure with no trip in the horizon still counts in the distribution.
  const high = reachable[Math.floor(ordered.length / 2)];
  const { medianSeconds, fits } = departureStats(seconds.flat(), LIMIT_SECONDS);
  const example = high && { minute: high.minute, draw: high.draw, ...high.journey,
    components: components(high.minute, high.journey) };
  return { status: "modelled" as const, fits, total: ordered.length, beyondHorizon: ordered.length - reachable.length,
    medianSeconds, seconds, example, r5Comparison: { sameSeconds, sameEligibility } };
}

export function baseline(trip: Commute | null | undefined) {
  if (!trip) return null;
  return {
    seconds: trip.totalMin * 60,
    legs: trip.legs.map(leg => ({ type: leg.type, seconds: leg.minutes * 60,
      ...(leg.route && { line: leg.route }), ...(leg.from && { from: leg.from.trim() }), ...(leg.to && { to: leg.to.trim() }) })),
  };
}

export type Row = {
  home: string; name: string; baseline: ReturnType<typeof baseline>; pilot: ReturnType<typeof summarize>;
};
export type DestinationResult = { id: string; name: string; lat: number; lng: number; homes: Row[] };
const minutes = (seconds: number) => (seconds / 60).toFixed(1);
const displayTime = (seconds: number) => [Math.floor(seconds / 3600), Math.floor(seconds % 3600 / 60)]
  .map(v => String(v).padStart(2, "0")).join(":");

export function comparison(destinations: DestinationResult[]) {
  const lines = ["# Morning commute comparison", "",
    "Wednesday 9 December 2026, Malaysia time. Each home has 31 departure minutes from 07:30 through 08:00 and 12 possible frequency-service timetables per minute. Eligibility uses the full 1,800-second cutoff. The percentages describe the modelled trips. [Method and inputs](README.md)", ""];
  for (const dest of destinations) {
    lines.push("## " + dest.name, "", "| Fictional rental | Atlas min | Pilot median min | Within 30 min | Median itinerary |",
      "| --- | ---: | ---: | ---: | --- |");
    const differences: string[] = [];
    for (const row of dest.homes) {
      const { pilot: p, baseline: base } = row;
      const atlas = base ? minutes(base.seconds) : "Unavailable";
      if (p.status === "missing") {
        lines.push(`| ${row.name} | ${atlas} | Unknown | Unknown | ${p.reason} |`);
        continue;
      }
      const label = p.example ? (p.example.legs.map(l => l.line).join(" → ") || "Walk") : "Outside 90 min";
      lines.push(`| ${row.name} | ${atlas} | ${p.medianSeconds === null ? ">90" : minutes(p.medianSeconds)} | ${p.fits}/${p.total} (${(100 * p.fits / p.total).toFixed(1)}%) | ${label} |`);
      if (!base || !p.example || p.medianSeconds === null || (base.seconds <= LIMIT_SECONDS) === (p.medianSeconds <= LIMIT_SECONDS)) continue;
      const e = p.example, c = e.components;
      const oldRoute = base.legs.filter(l => l.type === "ride").map(l => l.line).join(" → ") || "walking";
      const oldFoot = base.legs.filter(l => l.type === "walk").reduce((s, l) => s + l.seconds, 0);
      differences.push(`- **${row.name}.** The atlas gives ${atlas} min via ${oldRoute}, including ${minutes(oldFoot)} min on the first and final walks. A representative pilot departure at ${displayTime(START_SECONDS + e.minute * 60)} takes ${minutes(e.seconds)} min via ${label}. It includes ${minutes(c.firstWalk + c.finalWalk)} min on the first and final walks, ${minutes(c.wait)} waiting, ${minutes(c.ride)} riding and ${minutes(c.transfer)} walking between services.`);
    }
    lines.push("", ...(differences.length ? differences : ["All comparable rentals keep their 30-minute classification at the pilot median."]), "");
  }
  return lines.join("\n").trimEnd() + "\n";
}
