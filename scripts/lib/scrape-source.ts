import type { Db } from "../../lib/db";
import type { Listing } from "../../lib/types";
import { DETAIL_REFRESH_HOURS } from "../config";
import { SourceError, type SourceAdapter } from "./source";

type SourceStatus = "usable" | "empty" | "partial" | "failed";
type ScrapeStore = Pick<Db, "upsertListings">;

export async function scrapeSource(
  adapter: SourceAdapter,
  areas: string[],
  known: ReadonlyMap<string, Listing>,
  store: ScrapeStore,
  options: { maxPages: number; refresh: boolean; dryRun: boolean },
  log: Pick<Console, "log" | "error"> = console
): Promise<SourceStatus> {
  log.log(`\n=== ${adapter.name}: ${areas.length} areas, up to ${options.maxPages} pages each ===`);
  const found = new Map<string, string>();
  const rows: Listing[] = [];
  let pageErrors = 0;
  let malformed = 0;
  let cappedAreas = 0;
  let emptyPages = 0;
  let repeatedPages = 0;
  let detailErrors = 0;
  let fresh = 0;
  let retained = 0;
  let excluded = 0;
  let closeFailed = false;
  try {
    for (const [areaIndex, area] of areas.entries()) {
      const areaIds = new Set<string>();
      for (let page = 1; page <= options.maxPages; page++) {
        try {
          const { links, itemCount, malformedCount } = await adapter.listPage(area, page);
          malformed += malformedCount ?? 0;
          if (itemCount === 0) {
            emptyPages++;
            break;
          }
          if (links.length && links.every(({ sourceId }) => areaIds.has(sourceId))) {
            repeatedPages++;
            break;
          }
          for (const { sourceId, url } of links) {
            areaIds.add(sourceId);
            found.set(sourceId, url);
          }
          if (page === options.maxPages) cappedAreas++;
        } catch (error) {
          pageErrors++;
          log.error(`  area ${areaIndex + 1}, page ${page} failed${sourceError(error)}`);
          break;
        }
      }
    }

    const freshCutoff = Date.now() - DETAIL_REFRESH_HOURS * 3600 * 1000;
    for (const [sourceId, url] of found) {
      const prev = known.get(sourceId);
      if (prev?.isActive && !options.refresh && !adapter.alwaysRefreshDetails &&
          Date.parse(prev.lastSeen) > freshCutoff && usableListing(prev, adapter.name, sourceId)) {
        // Updating lastSeen here would defer detail checks on frequent scrapes.
        fresh++;
        continue;
      }
      try {
        const listing = await adapter.fetchDetail(url, sourceId, prev);
        if (listing === "excluded") {
          excluded++;
          continue;
        }
        if (listing && usableListing(listing, adapter.name, sourceId)) {
          rows.push(listing);
          continue;
        }
      } catch (error) {
        const reason = sourceError(error);
        if (reason) log.error(`  detail request failed${reason}`);
      }
      detailErrors++;
      if (prev) retained++;
    }
  } finally {
    try {
      await adapter.close?.();
    } catch {
      closeFailed = true;
      log.error("  source resources failed to close");
    }
  }

  log.log(
    `  index: ${found.size} links, ${cappedAreas} capped areas, ${emptyPages} empty pages, ${repeatedPages} repeated pages, ${pageErrors} failed pages, ${malformed} malformed entries`
  );
  log.log(
    `  details: ${rows.length} usable, ${fresh} still fresh, ${excluded} excluded, ${detailErrors} failed (${retained} stored listings retained)`
  );
  const hasErrors = !!(pageErrors || malformed || repeatedPages || detailErrors || closeFailed);
  const hasResults = rows.length > 0 || fresh > 0;

  if (options.dryRun) {
    const prices = rows.map((row) => row.priceRm);
    const rent = prices.length
      ? ` (RM ${Math.min(...prices)}–${Math.max(...prices)}/month, valid map coordinates)`
      : "";
    log.log(`  dry run: ${rows.length} would be saved${rent}`);
  } else if (rows.length) {
    try {
      await store.upsertListings(rows);
      log.log(`  storage: ${rows.length} listings saved`);
    } catch {
      log.error("  storage write failed. Some updates may have been saved.");
      log.log("  status: failed");
      return "failed";
    }
  }

  // These indexes cannot establish a full source inventory, even when every
  // requested page loads. Absence is never evidence for automatic deactivation.
  const status = hasErrors ? (hasResults ? "partial" : "failed") : (hasResults ? "usable" : "empty");
  log.log(`  status: ${status}`);
  return status;
}

function sourceError(error: unknown) {
  return error instanceof SourceError ? ` (${error.message})` : "";
}

function usableListing(row: Listing, source: Listing["source"], sourceId: string) {
  return row.source === source && row.sourceId === sourceId &&
    typeof row.title === "string" && row.title.trim().length > 0 &&
    Number.isFinite(row.priceRm) && row.priceRm > 0 &&
    Number.isFinite(row.lat) && Math.abs(row.lat) <= 90 &&
    Number.isFinite(row.lng) && Math.abs(row.lng) <= 180;
}
