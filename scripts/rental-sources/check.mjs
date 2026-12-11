import { readFile } from "node:fs/promises";
import { validateRentalSources } from "../../atlas/lib/rental-sources.mjs";

const [kind, path] = process.argv.slice(2);
const snapshot = validateRentalSources(JSON.parse(await readFile(path, "utf8")), kind);
const label = kind === "programme" ? "KL housing programmes" : "current rental offers";
console.log(`${snapshot.homes.length} ${label} · checked ${snapshot.checkedAt}`);
