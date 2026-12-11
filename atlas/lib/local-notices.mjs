import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { malaysiaDay, validateRentalSources } from "./rental-sources.mjs";

const threeDays = 72 * 60 * 60 * 1000;

export async function readLocalNotices(directory, now = new Date()) {
  const today = malaysiaDay(now);
  const homes = [];
  const checkedDates = [];
  let invalid = false;
  for (const [filename, publisher] of [["belive.json", "BeLive"], ["sepang.json", "MPSepang"]]) {
    try {
      const raw = JSON.parse(await readFile(join(directory, filename), "utf8"));
      const data = validateRentalSources(raw, "listing");
      if (data.homes.some((home) => home.source.name !== publisher)) throw Error("Unexpected publisher");
      const checked = Date.parse(data.checkedAt);
      if (checked > now.valueOf()) throw Error("Future check date");
      const freshThrough = new Date(checked + threeDays).toISOString();
      if (publisher === "BeLive" && Date.parse(freshThrough) <= now.valueOf()) continue;
      checkedDates.push(checked);
      for (const home of data.homes) {
        if (home.closesOn && home.closesOn < today) continue;
        homes.push(publisher === "BeLive"
          ? { ...home, checkedAt: data.checkedAt, freshThrough }
          : { ...home, checkedAt: data.checkedAt });
      }
    } catch (error) {
      if (error.code !== "ENOENT") {
        console.error("Invalid local rental snapshot for " + publisher + ". Refresh this source.");
        invalid = true;
      }
    }
  }
  if (!checkedDates.length) {
    if (invalid) throw Error("Local rental snapshots could not be read");
    return null;
  }
  return { schemaVersion: 1, checkedAt: new Date(Math.min(...checkedDates)).toISOString(), homes };
}
