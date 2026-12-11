import type { Listing } from "../../lib/types";

export interface ListingLink {
  url: string;
  sourceId: string;
}

export interface ListingPage {
  links: ListingLink[];
  /** Count before filtering (e.g. rented listings); only a parsed empty payload can be zero. */
  itemCount: number;
  malformedCount?: number;
}

/** Expected source errors whose messages are safe to include in logs. */
export class SourceError extends Error {}

export interface SourceAdapter {
  name: Listing["source"];
  listPage(area: string, page: number): Promise<ListingPage>;
  /** A null result is unusable; an excluded listing is outside the configured scope. */
  fetchDetail(url: string, sourceId: string, prev?: Listing): Promise<Listing | null | "excluded">;
  /** Details come mainly from the index data, so always refresh them. */
  alwaysRefreshDetails?: boolean;
  close?(): Promise<void>;
}

export function parseNextData(raw: string | null): unknown {
  if (!raw) throw new SourceError("missing listing payload");
  try {
    return JSON.parse(raw);
  } catch {
    throw new SourceError("invalid listing payload JSON");
  }
}
