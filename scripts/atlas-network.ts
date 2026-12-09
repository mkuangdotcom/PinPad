import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rename, rmdir, unlink, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { buildAtlasNetwork } from "./lib/atlas-gtfs";

const root = resolve(import.meta.dirname, "..");
const categories = ["rapid-rail-kl", "rapid-bus-mrtfeeder", "rapid-bus-kl"];
const sha256 = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");

async function fetchZip(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

async function main() {
  const { values } = parseArgs({ options: {
    "service-date": { type: "string" },
    "feed-dir": { type: "string" },
    out: { type: "string", default: join(root, "atlas/public/assets/network.json") },
  } });
  const serviceDate = values["service-date"] ?? "";
  const date = new Date(`${serviceDate}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(serviceDate) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== serviceDate) {
    throw new Error("Pass a valid Malaysia service date with --service-date YYYY-MM-DD");
  }

  const feedDir = values["feed-dir"];
  const inputs = await Promise.all(categories.map(async (category) => {
    const url = `https://api.data.gov.my/gtfs-static/prasarana?category=${category}`;
    const bytes = feedDir ? await readFile(join(feedDir, `${category}.zip`)) : await fetchZip(url);
    return { category, url, bytes, sha256: sha256(bytes) };
  }));
  const feeds = inputs.map(({ category, url, sha256 }) => ({ category, url, sha256 }));
  const network = buildAtlasNetwork(inputs, date, { serviceDate, timezone: "Asia/Kuala_Lumpur", feeds });
  if (!feedDir) {
    const archive = join(root, ".data/atlas-gtfs", `${serviceDate}-${sha256(JSON.stringify(feeds))}`);
    await mkdir(archive, { recursive: true });
    await Promise.all(inputs.map(({ category, bytes }) => writeFile(join(archive, `${category}.zip`), bytes)));
    console.log(`Source ZIPs: ${archive}`);
  }

  const output = resolve(values.out);
  await mkdir(dirname(output), { recursive: true });
  const scratch = await mkdtemp(join(dirname(output), ".network-"));
  const temporary = join(scratch, "network.json");
  try {
    await writeFile(temporary, JSON.stringify(network) + "\n");
    await rename(temporary, output);
  } finally {
    await unlink(temporary).catch((error) => { if (error.code !== "ENOENT") throw error; });
    await rmdir(scratch);
  }
  console.log(`Wrote ${network.lines.length} lines for ${serviceDate} (MYT) to ${output}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
