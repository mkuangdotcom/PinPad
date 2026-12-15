import { randomUUID } from "node:crypto";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import {
  PHONE_LIKE, SNAPSHOT_PUBLISHERS, validateListingSnapshot, validateRentalSources,
} from "../../atlas/lib/rental-sources.mjs";

const files = { SpeedHome: "speedhome", Roomz: "roomz", BeLive: "belive", MPSepang: "sepang" };

async function readJson(path) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

function publicRecord(home) {
  const record = { ...home };
  delete record.photos;
  delete record.photoScope;
  const clean = (text) => text.replace(new RegExp(PHONE_LIKE.source, "g"), "")
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "").replace(/\s+/g, " ").trim();
  const area = clean(record.area) || "Klang Valley";
  return { ...record, area, name: clean(record.name) || `${record.type} in ${area}` };
}

// A source that failed or was not refreshed keeps its records from the previous
// snapshot, with the date they were last scraped.
export async function publishSnapshot(localDir, output) {
  const previous = await readJson(output);
  if (previous) validateListingSnapshot(previous);
  const sources = [];
  const homes = [];
  const report = [];
  for (const name of SNAPSHOT_PUBLISHERS) {
    const local = await readJson(join(localDir, files[name] + ".json"));
    const kept = previous?.sources.find((source) => source.name === name);
    let fresh = null;
    if (local) {
      try {
        fresh = validateRentalSources(local, "listing");
        if (fresh.homes.some((home) => home.source.name !== name)) fresh = null;
      } catch {
        fresh = null;
      }
    }
    if (fresh && (!kept || Date.parse(fresh.checkedAt) >= Date.parse(kept.checkedAt))) {
      const records = fresh.homes.map(publicRecord);
      sources.push({ name, checkedAt: fresh.checkedAt, count: records.length });
      homes.push(...records);
      report.push(`${name}: ${records.length} listings scraped at ${fresh.checkedAt}`);
    } else if (kept) {
      const records = previous.homes.filter((home) => home.source.name === name);
      sources.push(kept);
      homes.push(...records);
      report.push(`${name}: kept ${records.length} listings from ${kept.checkedAt}`);
    } else {
      report.push(`${name}: no data`);
    }
  }
  if (!sources.length) throw Error("No listing source has data to publish");
  homes.sort((a, b) => a.source.name.localeCompare(b.source.name) || a.id.localeCompare(b.id));
  const scrapedAt = sources.map((source) => source.checkedAt).sort().at(-1);
  const snapshot = validateListingSnapshot({ schemaVersion: 1, scrapedAt, sources, homes });
  const target = resolve(output);
  const temporary = target + "." + randomUUID() + ".tmp";
  try {
    await writeFile(temporary, JSON.stringify(snapshot, null, 2) + "\n", { flag: "wx" });
    await rename(temporary, target);
  } finally {
    await rm(temporary, { force: true });
  }
  return { snapshot, report };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { values } = parseArgs({ options: {
    input: { type: "string", default: ".data/rental-sources" },
    output: { type: "string", default: "atlas/data/listings-snapshot.json" },
  } });
  try {
    const { snapshot, report } = await publishSnapshot(values.input, values.output);
    for (const line of report) console.log(line);
    console.log(`Snapshot: ${snapshot.homes.length} listings, last scraped ${snapshot.scrapedAt}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
