import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const publishers = ["belive", "sepang", "speedhome", "roomz", "mudah", "ibilik"];
const sources = process.argv.length > 2 ? process.argv.slice(2) : publishers;
if (!sources.every((source) => publishers.includes(source))) {
  throw Error("Choose belive, sepang, speedhome, roomz, mudah or ibilik");
}

async function refresh(source) {
  const attemptedAt = new Date().toISOString();
  const success = await new Promise((resolve) => {
    const child = spawn(process.execPath, [
      "--import", "tsx", `scripts/rental-sources/${source}.mts`,
      "--output", `.data/rental-sources/${source}.json`,
    ], { cwd: root, stdio: "inherit" });
    child.once("error", () => resolve(false));
    child.once("close", (code) => resolve(code === 0));
  });
  if (!success) {
    // Preserve the last good data. A later successful check supersedes this marker.
    const dir = join(root, ".data", "rental-sources");
    const target = join(dir, source + ".last-failure.json");
    const temporary = target + "." + randomUUID() + ".tmp";
    await mkdir(dir, { recursive: true });
    try {
      await writeFile(temporary, JSON.stringify({ attemptedAt }), { flag: "wx", mode: 0o600 });
      await rename(temporary, target);
    } finally {
      await rm(temporary, { force: true });
    }
  }
  return success;
}

const outcomes = await Promise.allSettled([...new Set(sources)].map(refresh));
if (outcomes.some((outcome) => outcome.status !== "fulfilled" || !outcome.value)) process.exitCode = 1;
