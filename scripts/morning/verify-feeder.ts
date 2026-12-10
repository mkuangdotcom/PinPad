import { strict as assert } from "node:assert";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import { activeServices } from "../lib/atlas-gtfs";
import { hmsToSecs, parseCsv } from "../lib/gtfs";
import type { Leg, Raw } from "./report";

// Cross-check the clock times and direction of every distinct feeder leg StayKL selected
// against a single actual trip running on the service date, independently of R5.
export async function checkFeederLegs(raw: Raw, directory: string, serviceDate: string) {
  const prefix = "rapid-bus-mrtfeeder:";
  const legs = new Map<string, Leg>();
  for (const { journey } of raw.observations) {
    for (const leg of journey?.legs ?? []) {
      if (leg.routeId.startsWith(prefix)) {
        legs.set(JSON.stringify([leg.routeId, leg.boardStop, leg.alightStop, leg.boardTime, leg.rideSeconds]), leg);
      }
    }
  }
  assert(legs.size > 0, "The pilot must exercise a scheduled feeder journey");
  const files = unzipSync(await readFile(join(directory, "rapid-bus-mrtfeeder.zip")));
  const read = (name: string) => files[name + ".txt"] ? parseCsv(strFromU8(files[name + ".txt"])) : [];
  const active = activeServices(read("calendar"), read("calendar_dates"), new Date(serviceDate + "T00:00:00Z"));
  const routes = new Map(read("trips").filter(t => active.has(t.service_id)).map(t => [t.trip_id, t.route_id]));
  type StopTime = { id: string; seq: number; dep: number; arr: number };
  const trips = new Map<string, StopTime[]>();
  for (const row of read("stop_times")) {
    if (!routes.has(row.trip_id)) continue;
    const times = trips.get(row.trip_id) ?? [];
    times.push({ id: row.stop_id, seq: Number(row.stop_sequence), dep: hmsToSecs(row.departure_time), arr: hmsToSecs(row.arrival_time) });
    trips.set(row.trip_id, times);
  }
  const departures = new Map<string, { stop: StopTime; times: StopTime[] }[]>();
  for (const [trip, times] of trips) {
    for (const stop of times) {
      const key = JSON.stringify([prefix + routes.get(trip), prefix + stop.id, stop.dep]);
      const matches = departures.get(key) ?? [];
      matches.push({ stop, times });
      departures.set(key, matches);
    }
  }
  for (const leg of legs.values()) {
    const matches = departures.get(JSON.stringify([leg.routeId, leg.boardStop, leg.boardTime])) ?? [];
    assert(matches.some(({ stop, times }) => times.some(end =>
      end.seq > stop.seq && prefix + end.id === leg.alightStop && end.arr === leg.boardTime + leg.rideSeconds)),
    "No active scheduled trip for " + JSON.stringify(leg));
  }
  return legs.size;
}
