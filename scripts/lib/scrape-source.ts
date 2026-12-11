import type { Db } from "../../lib/db";
import type { Listing } from "../../lib/types";
import { DETAIL_REFRESH_HOURS, SCRAPE_WRITE_BATCH_SIZE, SCRAPE_WRITE_MAX_DELAY_MS } from "../config";
import { SourceError, type SourceAdapter } from "./source";

type SourceStatus = "usable" | "empty" | "partial" | "failed";
type ScrapeStore = Pick<Db, "upsertListings">;
type Detail = Awaited<ReturnType<SourceAdapter["fetchDetail"]>>;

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
  let pending: Listing[] = [];
  let flushAt = 0;
  let saved = 0;
  let usable = 0;
  let minRent = Infinity;
  let maxRent = 0;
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
  let storageFailed = false;

  async function flushPending() {
    if (!pending.length) return true;
    const batch = pending;
    pending = [];
    try {
      await store.upsertListings(batch);
      saved += batch.length;
      log.log(`  storage: ${batch.length} listings saved (${saved} total)`);
      return true;
    } catch (error) {
      storageFailed = true;
      log.error(`  storage write failed. Earlier batches saved ${saved} listings. Retry to confirm this batch.`);
      if (error && typeof error === "object" && "code" in error && error.code === "PGRST202") {
        log.error("  Apply supabase/schema.sql and check that the listings function is available.");
      }
      return false;
    }
  }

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
      if (prev && !options.refresh && !adapter.alwaysRefreshDetails &&
          Date.parse(prev.lastSeen) > freshCutoff && usableListing(prev, adapter.name, sourceId)) {
        // Updating lastSeen here would defer detail checks on frequent scrapes.
        fresh++;
        continue;
      }
      if (pending.length && Date.now() >= flushAt && !(await flushPending())) break;
      let listing: Detail = null;
      try {
        const request = adapter.fetchDetail(url, sourceId, prev);
        listing = pending.length ? await waitForDetail(request, flushAt, flushPending) : await request;
      } catch (error) {
        const reason = sourceError(error);
        if (reason) log.error(`  detail request failed${reason}`);
      }
      if (storageFailed) break;
      if (listing === "excluded") {
        excluded++;
        continue;
      }
      if (listing && usableListing(listing, adapter.name, sourceId)) {
        usable++;
        if (options.dryRun) {
          minRent = Math.min(minRent, listing.priceRm);
          maxRent = Math.max(maxRent, listing.priceRm);
        } else {
          if (!pending.length) flushAt = Date.now() + SCRAPE_WRITE_MAX_DELAY_MS;
          pending.push(listing);
          if (pending.length === SCRAPE_WRITE_BATCH_SIZE && !(await flushPending())) break;
        }
        continue;
      }
      detailErrors++;
      if (prev) retained++;
      if (!(await flushPending())) break;
    }
    if (!storageFailed) await flushPending();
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
    `  details: ${usable} usable, ${fresh} still fresh, ${excluded} excluded, ${detailErrors} failed (${retained} stored listings retained)`
  );
  const hasErrors = !!(pageErrors || malformed || repeatedPages || detailErrors || closeFailed);
  const hasResults = usable > 0 || fresh > 0;

  if (options.dryRun) {
    const rent = usable
      ? ` (RM ${minRent}–${maxRent}/month, valid map coordinates)`
      : "";
    log.log(`  dry run: ${usable} would be saved${rent}`);
  }

  // These indexes cannot establish a full source inventory, even when every
  // requested page loads. Absence is never evidence for automatic deactivation.
  const status = storageFailed ? "failed"
    : hasErrors ? (hasResults ? "partial" : "failed")
      : (hasResults ? "usable" : "empty");
  log.log(`  status: ${status}`);
  return status;
}

async function waitForDetail(request: Promise<Detail>, flushAt: number, flush: () => Promise<unknown>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Let a slow detail proceed while verified rows are saved. The next detail
  // still waits for both operations, keeping the existing request pacing.
  const flushDue = new Promise<null>((resolve) => {
    timer = setTimeout(resolve, Math.max(0, flushAt - Date.now()), null);
  });
  try {
    const completed = await Promise.race([request.then((listing) => ({ listing })), flushDue]);
    if (completed) return completed.listing;
    await flush();
    // Even when storage fails, let the already-started request settle before
    // the caller closes the browser or begins another source.
    return await request;
  } finally {
    clearTimeout(timer);
  }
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
