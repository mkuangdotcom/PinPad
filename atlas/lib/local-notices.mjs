import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { malaysiaDay, validateRentalSources } from "./rental-sources.mjs";

const threeDays = 72 * 60 * 60 * 1000;

async function readFailureDate(directory, key) {
  try {
    const failure = JSON.parse(await readFile(join(directory, key + ".last-failure.json"), "utf8"));
    return Date.parse(failure.attemptedAt) || 0;
  } catch {
    return 0;
  }
}

async function readSource(directory, key, name, now) {
  const lastFailure = await readFailureDate(directory, key);
  const source = { name, status: "missing", checkedAt: null, count: 0 };
  let homes = [];
  try {
    const raw = JSON.parse(await readFile(join(directory, key + ".json"), "utf8"));
    const data = validateRentalSources(raw, "listing");
    if (data.homes.some((home) => home.source.name !== name)) throw Error("Unexpected publisher");
    const checked = Date.parse(data.checkedAt);
    if (checked > now.valueOf()) throw Error("Future check date");

    source.checkedAt = data.checkedAt;
    source.lastCount = data.homes.length;
    source.status = "available";
    if (name !== "MPSepang") {
      const freshThrough = new Date(checked + threeDays).toISOString();
      source.freshThrough = freshThrough;
      if (Date.parse(freshThrough) <= now.valueOf()) source.status = "stale";
      else homes = data.homes.map((home) => ({
        ...home,
        // Older snapshots included the fee wording in the price note.
        priceBasis: name === "BeLive" ? home.priceBasis.replace(", including charges.", ".") : home.priceBasis,
        checkedAt: data.checkedAt,
        freshThrough,
      }));
    } else {
      const day = malaysiaDay(now);
      homes = data.homes.filter((home) => home.closesOn >= day)
        .map((home) => ({ ...home, checkedAt: data.checkedAt }));
      if (data.homes.length && !homes.length) source.status = "closed";
    }
    if (lastFailure > checked && source.status === "available") source.status = "failed";
    source.count = homes.length;
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.error("Invalid local rental snapshot for " + name + ". Refresh this source.");
      source.status = "invalid";
    } else if (lastFailure) source.status = "failed";
  }
  return { homes, source };
}

export async function readLocalNotices(directory, now = new Date()) {
  const results = await Promise.all([
    readSource(directory, "belive", "BeLive", now),
    readSource(directory, "sepang", "MPSepang", now),
    readSource(directory, "speedhome", "SpeedHome", now),
    readSource(directory, "roomz", "Roomz", now),
    readSource(directory, "mudah", "Mudah", now),
    readSource(directory, "ibilik", "iBilik", now),
  ]);
  const sources = results.map((result) => result.source);
  const dates = sources.filter((source) => source.checkedAt).map((source) => Date.parse(source.checkedAt));
  return {
    schemaVersion: 1,
    checkedAt: dates.length ? new Date(Math.max(...dates)).toISOString() : null,
    homes: results.flatMap((result) => result.homes),
    sources,
  };
}
