import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import { parseCsv } from "../lib/gtfs";
import { MINUTES, type Observation, type Raw } from "./report";

// The upper middle journey is a real example. The displayed median may sit
// between this journey and the previous one when the sample count is even.
function example(samples: Observation[]) {
  const ordered = [...samples].sort((a, b) => (a.journey?.seconds ?? Infinity) - (b.journey?.seconds ?? Infinity)
    || a.minute - b.minute || a.draw - b.draw);
  const sample = ordered[Math.floor(ordered.length / 2)];
  const j = sample?.journey;
  return j ? { minute: sample.minute, seconds: j.seconds, firstWalk: j.firstWalk, finalWalk: j.finalWalk,
    legs: j.legs.map(l => ({ line: l.line, from: l.boardStop, to: l.alightStop,
      boardTime: l.boardTime, rideSeconds: l.rideSeconds, transferSeconds: l.transferSeconds })) } : null;
}

export async function mapExamples(raw: Raw, inputs: string, feeds: string[], date: string) {
  const byDestination = new Map<string, Map<string, Observation[]>>();
  for (const o of raw.observations) {
    const homes = byDestination.get(o.destination) ?? new Map<string, Observation[]>();
    const samples = homes.get(o.home) ?? [];
    samples.push(o);
    homes.set(o.home, samples);
    byDestination.set(o.destination, homes);
  }
  const used = new Set<string>();
  const destinations = Object.fromEntries([...byDestination].map(([id, homes]) => [id, Object.fromEntries(
    [...homes].map(([home, samples]) => {
      const examples = [example(samples), ...Array.from({ length: MINUTES }, (_, i) => example(samples.filter(o => o.minute === i)))];
      for (const trip of examples) for (const leg of trip?.legs ?? []) { used.add(leg.from); used.add(leg.to); }
      return [home, examples];
    }))]));
  const stops: Record<string, { name: string; lng: number; lat: number }> = {};
  for (const feed of feeds) {
    const files = unzipSync(await readFile(join(inputs, feed + ".zip")), { filter: f => f.name === "stops.txt" });
    for (const stop of parseCsv(strFromU8(files["stops.txt"]))) {
      const id = feed + ":" + stop.stop_id;
      if (used.has(id)) stops[id] = { name: stop.stop_name.trim(), lng: Number(stop.stop_lon), lat: Number(stop.stop_lat) };
    }
  }
  for (const id of used) if (!stops[id]) throw Error("Missing itinerary stop " + id);
  return { serviceDate: date, stops, destinations };
}
