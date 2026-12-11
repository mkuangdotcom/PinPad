import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
// Each publisher gets its own request budget, result file and exit status.
const outcomes = await Promise.all(["belive", "sepang"].map((source) =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, [
      "--import", "tsx", `scripts/rental-sources/${source}.mts`,
      "--output", `.data/rental-sources/${source}.json`,
    ], { cwd: root, stdio: "inherit" });
    child.on("error", () => resolve(false));
    child.on("close", (code) => resolve(code === 0));
  })
));
if (!outcomes.every(Boolean)) process.exitCode = 1;
