import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

if (Number(process.versions.node.split(".")[0]) < 22) {
  console.error("Install Node.js 22 or newer, then run npm run demo again.");
  process.exit(1);
}

// Use the npm CLI that launched this command, including on Windows.
const root = fileURLToPath(new URL("../", import.meta.url));
process.chdir(root);
function runNode(args) {
  const result = spawnSync(process.execPath, args, { stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.signal) process.exit(1);
  return result.status ?? 1;
}
const npm = process.env.npm_execpath;
const stamp = "node_modules/.pinpad-demo-lock";
const lock = createHash("sha256").update(readFileSync("package-lock.json"))
  .update([process.platform, process.arch, process.versions.modules].join("/")).digest("hex");

if (!existsSync(stamp) || readFileSync(stamp, "utf8") !== lock) {
  const installed = runNode([npm, "ci", "--include=dev", "--no-audit", "--no-fund"]);
  if (installed) process.exit(installed);
  writeFileSync(stamp, lock);
}
if (runNode(["node_modules/playwright/cli.js", "install", "--only-shell", "chromium"])) {
  console.warn("Chromium installation failed. SpeedHome and Mudah need Chromium to refresh.");
}
if (runNode(["scripts/rental-sources/refresh.mjs"])) {
  console.warn("Some sources could not refresh. The atlas will show which sources are available.");
}
process.exitCode = runNode([npm, "run", "atlas:build"]);
