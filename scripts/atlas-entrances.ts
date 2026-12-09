import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { replayEntranceWalks, type EntranceInputs } from "../atlas/lib/entrance-walks";

const { values } = parseArgs({ options: { out: { type: "string" } } });
const output = values.out ?? "atlas/public/assets/entrance-walks.json";
const inputs: EntranceInputs = JSON.parse(readFileSync(
  new URL("../atlas/data/station-entrances/bukit-bintang.json", import.meta.url), "utf8",
));
const walks = replayEntranceWalks(inputs);
writeFileSync(output, JSON.stringify(walks) + "\n");
console.log("Wrote " + output);
