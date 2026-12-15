/**
 * Scrape rental sources into the database (file backend locally,
 * Supabase when SUPABASE_URL + SUPABASE_SERVICE_KEY are set).
 *
 *   npm run scrape                                 # all areas, default caps
 *   npm run scrape -- --areas=selangor/bandar-utama,kuala-lumpur/ttdi
 *   npm run scrape -- --max-pages=5 --refresh      # deeper crawl, re-fetch details
 *   npm run scrape -- --skip-walk                  # skip OSRM walk-time routing
 */
import "./lib/env";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  IBILIK_AREAS,
  MUDAH_AREAS,
  SPEEDHOME_AREAS,
  MAX_PAGES_PER_AREA,
} from "./config";
import { ibilik } from "./adapters/ibilik";
import { mudah } from "./adapters/mudah";
import { speedhome } from "./adapters/speedhome";
import { hasAreaOnlyPin } from "../lib/area-pin";
import { hasUnverifiedMudahPin } from "../lib/mudah-location";
import { scrapeSource } from "./lib/scrape-source";
import type { SourceAdapter } from "./lib/source";
import type { Listing, WalkEntry } from "../lib/types";

const args = new Map<string, string>(
  process.argv.slice(2).map((a) => {
    const m = a.match(/^--([^=]+)(?:=(.*))?$/);
    return m ? [m[1], m[2] ?? "true"] : [a, "true"];
  })
);

const ADAPTERS: Record<string, SourceAdapter> = { ibilik, mudah, speedhome };
const AREA_DEFAULTS: Record<string, string[]> = {
  ibilik: IBILIK_AREAS,
  mudah: MUDAH_AREAS,
  speedhome: SPEEDHOME_AREAS,
};

async function main() {
  const sourceNames = [...new Set((args.get("source") ?? Object.keys(ADAPTERS).join(",")).split(","))];
  const specifiedAreas = args.get("areas")?.split(",");
  const maxPages = Number(args.get("max-pages") ?? MAX_PAGES_PER_AREA);
  const budget = Number(args.get("walk-budget") ?? 150);
  const dryRun = args.has("dry-run");

  if (sourceNames.some((name) => !Object.hasOwn(ADAPTERS, name))) {
    console.error(`--source must name one or more of: ${Object.keys(ADAPTERS).join(", ")}`);
    return 1;
  }
  if (specifiedAreas?.some((area) => !area.trim())) {
    console.error("--areas must contain nonempty area paths");
    return 1;
  }
  if (!Number.isSafeInteger(maxPages) || maxPages < 1) {
    console.error("--max-pages must be a positive integer");
    return 1;
  }
  if (!Number.isSafeInteger(budget) || budget < 0) {
    console.error("--walk-budget must be a nonnegative integer");
    return 1;
  }
  if (Boolean(process.env.SUPABASE_URL) !== Boolean(process.env.SUPABASE_SERVICE_KEY)) {
    console.error("Storage configuration requires both SUPABASE_URL and SUPABASE_SERVICE_KEY");
    return 1;
  }

  let storage: typeof import("../lib/db");
  let existing: Listing[];
  try {
    storage = await import("../lib/db");
    console.log(`Storage backend: ${storage.dbBackend}`);
    existing = await storage.db.listListings();
    if (!Array.isArray(existing)) throw new Error("invalid listing store");
  } catch {
    console.error("Storage read failed. Check the selected backend and its configuration.");
    return 1;
  }

  // A later ad refresh may replace the old sports-office pin with a real
  // neighbourhood. Discard its walking routes before that replacement is saved.
  if (!dryRun && sourceNames.includes("mudah")) {
    const unverified = existing.filter(hasUnverifiedMudahPin);
    if (unverified.length) {
      try {
        const walks = await storage.db.getWalkCache();
        for (const listing of unverified) {
          if (walks[listing.id]?.length) await storage.db.clearWalkEntries(listing.id);
        }
      } catch {
        console.error("Could not clear walks for unverified Mudah locations. Retry the refresh.");
        return 1;
      }
    }
  }

  let hadErrors = false;
  let hadSuccessfulScan = false;
  for (const name of sourceNames) {
    const adapter = ADAPTERS[name];
    const areas = specifiedAreas ?? AREA_DEFAULTS[name];
    const known = new Map(
      existing.filter((l) => l.source === adapter.name).map((l) => [l.sourceId, l])
    );
    const status = await scrapeSource(adapter, areas, known, storage.db, {
      maxPages,
      refresh: args.has("refresh"),
      dryRun,
    });
    if (status === "failed" || status === "partial") hadErrors = true;
    if (status !== "failed") hadSuccessfulScan = true;
  }

  if (hadSuccessfulScan && !dryRun && !args.has("skip-walk") && budget > 0) {
    try {
      await computeWalkTimes(budget);
    } catch {
      console.error("Walk-time processing failed.");
      hadErrors = true;
    }
  }
  console.log(hadErrors ? "\nScrape finished with errors." : "\nScrape finished.");
  return hadErrors ? 1 : 0;
}

/** Fill walk_cache: real OSRM foot routes to the 3 nearest stations, for listings that lack them. */
async function computeWalkTimes(budget: number) {
  const { db } = await import("../lib/db");
  const { RailGraph } = await import("../lib/railGraph");
  const { walkingRoute } = await import("./lib/osrm");
  const graphData = JSON.parse(
    readFileSync(join(process.cwd(), "data", "rail-graph.json"), "utf8")
  );
  const graph = new RailGraph(graphData);

  const [listings, cache] = await Promise.all([db.listListings(), db.getWalkCache()]);
  const pending = listings.filter((l) =>
    l.isActive && !hasUnverifiedMudahPin(l) && !hasAreaOnlyPin(l) && !cache[l.id]?.some((e) => e.routed));
  const staleWalks = listings.filter((l) => hasAreaOnlyPin(l) && cache[l.id]?.length).map((l) => l.id);
  if (staleWalks.length) await db.clearWalkEntries(staleWalks);
  console.log(`\n=== walk times: ${pending.length} listings need routing (budget ${budget}) ===`);

  let checked = 0;
  let routed = 0;
  let estimatesOnly = 0;
  for (const l of pending.slice(0, budget)) {
    const nearest = graph.nearestStations(l.lat, l.lng, 3, 35, true); // rail only — bus-stop walks are short, estimates suffice
    const entries: WalkEntry[] = [];
    for (const st of nearest) {
      const route = await walkingRoute({ lat: l.lat, lng: l.lng }, { lat: st.lat, lng: st.lng });
      entries.push(
        route
          ? { stationId: st.id, walkMin: round1(route.minutes), meters: Math.round(route.meters), routed: true }
          : { stationId: st.id, walkMin: round1(st.walkMin), meters: Math.round(st.meters), routed: false }
      );
    }
    if (entries.length) {
      await db.setWalkEntries(l.id, entries);
      if (entries.some((entry) => entry.routed)) routed++;
      else estimatesOnly++;
    }
    checked++;
    if (checked % 20 === 0) console.log(`  …${checked} checked`);
  }
  console.log(`  checked ${checked} listings, ${routed} with foot routes, ${estimatesOnly} with estimates only`);
}

const round1 = (n: number) => Math.round(n * 10) / 10;

main()
  .then((status) => { process.exitCode = status; })
  .catch(() => {
    console.error("Scrape stopped unexpectedly.");
    process.exitCode = 1;
  });
