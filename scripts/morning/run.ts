import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { open, readFile, writeFile, mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { delimiter, dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { RailGraph } from "../../lib/railGraph";
import { metersToWalkMinutes } from "../../lib/geo";
import { homeAccess, indexStops, routeHomes, type Network, type Walk } from "../../atlas/lib/model";
import type { EntrancePilot } from "../../atlas/lib/entrance-walks";
import { readPublicSnapshot } from "../../atlas/lib/snapshot";
import { morningPlaces as places } from "../../atlas/lib/morning-places";
import { baseline, comparison, summarize, type Raw } from "./report";
import { mapExamples } from "./map-examples";
import { checkFeederLegs } from "./verify-feeder";

const root = resolve(import.meta.dirname, "../..");
const cache = join(root, ".data/r5-pilot");
const publicAssets = join(root, "atlas/public/assets");
const inputs = join(publicAssets, "morning-inputs");
const hash = (data: Uint8Array | string) => createHash("sha256").update(data).digest("hex");
const json = async <T>(path: string): Promise<T> => JSON.parse(await readFile(path, "utf8"));
const jarHash = "8bf56cd06964c42ff4b776977d3c39118692bdf3349dc01959d899ec20fb289e";
const jarUrl = "https://github.com/conveyal/r5/releases/download/v7.6/r5-v7.6-all.jar";

async function run() {
  const { values } = parseArgs({ options: { area: { type: "boolean" }, check: { type: "boolean" }, "r5-jar": { type: "string" } } });
  await mkdir(cache, { recursive: true });
  const temp = await mkdtemp(join(cache, "run-"));
  try {
    const jar = resolve(values["r5-jar"] ?? join(cache, "r5.jar"));
    let bytes: Uint8Array;
    try { bytes = await readFile(jar); }
    catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT" || values["r5-jar"]) throw e;
      console.log("Downloading the pinned R5 v7.6 analysis engine …");
      const res = await fetch(jarUrl, { signal: AbortSignal.timeout(180_000) });
      if (!res.ok) throw new Error("R5 download returned " + res.status);
      bytes = new Uint8Array(await res.arrayBuffer());
      assert.equal(hash(bytes), jarHash, "R5 download checksum");
      const download = join(temp, "r5.jar");
      await writeFile(download, bytes);
      await rename(download, jar);
    }
    assert.equal(hash(bytes), jarHash, "R5 JAR checksum");
    const fingerprints = await json<Record<string, string>>(join(inputs, "sha256.json"));
    for (const [name, expected] of Object.entries(fingerprints))
      assert.equal(hash(await readFile(join(inputs, name))), expected, name + " checksum");

    const { homes } = readPublicSnapshot();
    const network = await json<Network>(join(publicAssets, "network.json"));
    assert.equal(network.provenance.serviceDate, "2026-12-09", "Atlas and pilot need the same service date");
    const pilot = await json<EntrancePilot>(join(publicAssets, "entrance-walks.json"));
    const primary = await json<Record<string, Walk[]>>(join(publicAssets, "access.json"));
    const extra = await json<Record<string, Walk[]>>(join(publicAssets, "line-access.json"));
    const graph = new RailGraph(network.graph), stops = indexStops(graph.nodes);
    const lines = new Map(network.lines.map(line => [line.id, line]));
    const boarding = new Map(homes.map(home => [home.id, homeAccess(home,
      [...(primary[home.id] ?? []), ...(extra[home.id] ?? [])], graph, lines, stops, pilot).boarding]));
    for (const place of places) assert(Number.isFinite(place.lat) && Number.isFinite(place.lng));
    const points = homes.map(({ id, lat, lng }) => {
      const e = pilot.homes[id];
      if (e) assert.deepEqual(e.origin, [lng, lat], "Review moved entrance-pilot pin " + id);
      return { id, lat, lng, entranceSeconds: e?.walk ? Math.ceil(60 * metersToWalkMinutes(e.walk.metres)) : null,
        unknown: id === "seri" && !e?.walk ? "Unverified home-to-street connection across mapped construction" : null };
    });
    const request = join(temp, "request.json"), response = join(temp, "response.json");
    await writeFile(request, JSON.stringify({ homes: points, destinations: places }));
    console.log(values.area
      ? "Routing the morning map grid to three workplaces …"
      : "Building the walking network and routing 31 home departure minutes to three destinations …");
    const log = await open(join(temp, "r5.log"), "w");
    try {
      const compile = spawnSync("javac", ["-cp", jar, "-d", temp,
        join(root, "scripts/morning/StayKlRouter.java"), join(root, "scripts/morning/StayKlRouterTest.java"), join(root, "scripts/morning/MorningPilot.java"), join(root, "scripts/morning/MorningArea.java")],
        { encoding: "utf8" });
      if (compile.error) throw compile.error;
      if (compile.status !== 0) throw new Error("Java 21 compiler failed: " + compile.stderr);
      const fixture = spawnSync("java", ["-cp", temp, "StayKlRouterTest"], { encoding: "utf8" });
      if (fixture.error) throw fixture.error;
      if (fixture.status !== 0) throw new Error("Routing fixture failed: " + fixture.stderr);
      console.log(fixture.stdout.trim());
      const jvm = spawnSync("java", ["-XX:ActiveProcessorCount=4", "-Xmx4g", "-cp", temp + delimiter + jar,
        values.area ? "MorningArea" : "MorningPilot", inputs, request, values.area ? temp : response], { stdio: ["ignore", log.fd, log.fd] });
      if (jvm.error) throw jvm.error;
      if (jvm.status !== 0) throw new Error("Timetable comparison failed\n" + (await readFile(join(temp, "r5.log"), "utf8")).slice(-4500));
    } finally { await log.close(); }
    if (values.area) {
      const outDir = join(publicAssets, "morning-area");
      if (!values.check) await mkdir(outDir, { recursive: true });
      for (const name of [...places.map(p => p.id + ".bin"), "grid.json"]) {
        const staged = join(temp, name), target = join(outDir, name);
        if (values.check) assert.equal(hash(await readFile(target)), hash(await readFile(staged)), "Area replay differs: " + name);
        else await rename(staged, target);
      }
      console.log(values.check ? "Area replay matches." : "Saved morning travel-time areas.");
      return;
    }
    const raw = await json<Raw>(response);
    const feederChecks = await checkFeederLegs(raw, inputs, network.provenance.serviceDate);
    const destinations = places.map(place => {
      const { trips } = routeHomes({ graph, boarding }, homes, place);
      return { ...place, homes: homes.map(home => ({ home: home.id, name: home.name, origin: [home.lng, home.lat], baseline: baseline(trips.get(home.id)),
        pilot: summarize(raw.observations.filter(o => o.home === home.id && o.destination === place.id),
          raw.draws, raw.missing[home.id] || raw.missing[place.id]) })) };
    });
    const result = { schemaVersion: 1, engine: "StayKL destination timetable profiles", referenceEngine: "Conveyal R5 v7.6 FastRaptorWorker", serviceDate: network.provenance.serviceDate,
      timezone: network.provenance.timezone, firstDeparture: "07:30", lastDeparture: "08:00",
      stepMinutes: 1, boardingMarginSeconds: 60, referenceBoardingMarginSeconds: 61, drawsPerMinute: raw.draws, horizonMinutes: 90, cutoffMinutes: 30,
      inputHashes: fingerprints, verifiedScheduledFeederLegs: feederChecks, destinations };
    const examples = await mapExamples(raw, inputs, network.provenance.feeds.map(f => f.category), result.serviceDate);
    const snapshotId = hash(JSON.stringify([result, examples]));
    const outputs = [
      [join(publicAssets, "morning-trips.json"), JSON.stringify({ ...examples, snapshotId }) + "\n"],
      [join(publicAssets, "morning-commutes.json"), JSON.stringify({ ...result, snapshotId }) + "\n"],
      [join(root, "docs/morning-pilot/RESULTS.md"), comparison(destinations)],
    ];
    for (const [path, content] of outputs) {
      if (values.check) assert.equal(hash(await readFile(path)), hash(content), "Replay differs: " + path);
      else {
        const staging = await mkdtemp(join(dirname(path), ".morning-"));
        try {
          await writeFile(join(staging, "ready"), content);
          await rename(join(staging, "ready"), path);
        } finally { await rm(staging, { recursive: true, force: true }); }
      }
    }
    console.log(`${raw.observations.length} journeys evaluated; ${feederChecks} distinct scheduled feeder legs checked. ${values.check ? "Replay matches." : "Saved results."}`);
  } finally { await rm(temp, { recursive: true, force: true }); }
}

run().catch(e => { console.error(e.message); process.exitCode = 1; });
