import { randomUUID } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { validateRentalSources } from "../../atlas/lib/rental-sources.mjs";

export async function writeListingSnapshot(output, snapshot) {
  validateRentalSources(snapshot, "listing");
  const target = resolve(output);
  const temporary = target + "." + randomUUID() + ".tmp";
  await mkdir(dirname(target), { recursive: true });
  try {
    await writeFile(temporary, JSON.stringify(snapshot, null, 2) + "\n", { mode: 0o600, flag: "wx" });
    await rename(temporary, target);
  } finally {
    await rm(temporary, { force: true });
  }
}
