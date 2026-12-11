/**
 * Storage layer. Two backends behind one interface:
 *  - "supabase": when SUPABASE_URL + SUPABASE_SERVICE_KEY are set (production / Vercel)
 *  - "file":     local JSON under .data/ (development, or fully-local usage)
 * Server-side only — never import from client components.
 */
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Listing, Outreach, PricePoint, WalkCache, WalkEntry } from "./types";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export interface Db {
  listListings(): Promise<Listing[]>;
  /** Insert-or-update scraped details and prices, preserving operator-controlled flags. */
  upsertListings(rows: Listing[]): Promise<{ created: number; updated: number }>;
  createListing(row: Listing): Promise<void>;
  updateListing(id: string, patch: Partial<Listing>): Promise<void>;
  deleteListing(id: string): Promise<void>;
  getWalkCache(): Promise<WalkCache>;
  setWalkEntries(listingId: string, entries: WalkEntry[]): Promise<void>;
  /** Drop a listing's cached walk times (after its coordinates change); the nightly scrape re-routes it. */
  clearWalkEntries(listingId: string): Promise<void>;
  addPricePoints(points: PricePoint[]): Promise<void>;
  listPriceHistory(): Promise<PricePoint[]>;
  listOutreach(): Promise<Outreach[]>;
  upsertOutreach(row: Outreach): Promise<void>;
  deleteOutreach(listingId: string): Promise<void>;
}

/* ---------------------------- file backend ---------------------------- */

const DATA_DIR = join(process.cwd(), ".data");
const f = (name: string) => join(DATA_DIR, name);

function readJson<T>(name: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(f(name), "utf8")) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return fallback;
    throw error;
  }
}

function writeJson(name: string, value: unknown) {
  mkdirSync(DATA_DIR, { recursive: true });
  const temporary = f(`.${name}.${randomUUID()}.tmp`);
  try {
    writeFileSync(temporary, JSON.stringify(value, null, 1), { mode: 0o600 });
    renameSync(temporary, f(name));
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}

const fileDb: Db = {
  async listListings() {
    return readJson<Listing[]>("listings.json", []);
  },

  async upsertListings(rows) {
    const all = readJson<Listing[]>("listings.json", []);
    const byKey = new Map(all.map((l) => [`${l.source}|${l.sourceId}`, l]));
    const pricePoints: PricePoint[] = [];
    let created = 0,
      updated = 0;
    for (const row of rows) {
      const key = `${row.source}|${row.sourceId}`;
      const existing = byKey.get(key);
      if (existing) {
        if (existing.priceRm !== row.priceRm) {
          pricePoints.push({ listingId: existing.id, priceRm: row.priceRm, seenAt: row.lastSeen });
        }
        Object.assign(existing, row, {
          id: existing.id,
          firstSeen: existing.firstSeen,
          isActive: existing.isActive ?? true,
          isFav: existing.isFav,
          // a scrape that couldn't see the contact must not erase one we have
          phone: row.phone ?? existing.phone ?? null,
          contactName: row.contactName ?? existing.contactName ?? null,
        });
        updated++;
      } else {
        byKey.set(key, { ...row, isActive: true, isFav: false });
        pricePoints.push({ listingId: row.id, priceRm: row.priceRm, seenAt: row.firstSeen });
        created++;
      }
    }
    writeJson("listings.json", [...byKey.values()]);
    if (pricePoints.length) await fileDb.addPricePoints(pricePoints);
    return { created, updated };
  },

  async createListing(row) {
    const all = readJson<Listing[]>("listings.json", []);
    all.push(row);
    writeJson("listings.json", all);
  },

  async updateListing(id, patch) {
    const all = readJson<Listing[]>("listings.json", []);
    const idx = all.findIndex((l) => l.id === id);
    if (idx === -1) throw new Error(`listing ${id} not found`);
    all[idx] = { ...all[idx], ...patch, id };
    writeJson("listings.json", all);
  },

  async deleteListing(id) {
    const all = readJson<Listing[]>("listings.json", []);
    writeJson("listings.json", all.filter((l) => l.id !== id));
  },

  async getWalkCache() {
    return readJson<WalkCache>("walk-cache.json", {});
  },

  async setWalkEntries(listingId, entries) {
    const cache = readJson<WalkCache>("walk-cache.json", {});
    cache[listingId] = entries;
    writeJson("walk-cache.json", cache);
  },

  async clearWalkEntries(listingId) {
    const cache = readJson<WalkCache>("walk-cache.json", {});
    delete cache[listingId];
    writeJson("walk-cache.json", cache);
  },

  async addPricePoints(points) {
    const all = readJson<PricePoint[]>("price-history.json", []);
    all.push(...points);
    writeJson("price-history.json", all);
  },

  async listPriceHistory() {
    return readJson<PricePoint[]>("price-history.json", []);
  },

  async listOutreach() {
    return readJson<Outreach[]>("outreach.json", []);
  },

  async upsertOutreach(row) {
    const all = readJson<Outreach[]>("outreach.json", []);
    const idx = all.findIndex((o) => o.listingId === row.listingId);
    if (idx === -1) all.push(row);
    else all[idx] = row;
    writeJson("outreach.json", all);
  },

  async deleteOutreach(listingId) {
    const all = readJson<Outreach[]>("outreach.json", []);
    writeJson("outreach.json", all.filter((o) => o.listingId !== listingId));
  },
};

/* -------------------------- supabase backend -------------------------- */

function rowToListing(r: Record<string, unknown>): Listing {
  return {
    id: r.id as string,
    source: r.source as Listing["source"],
    sourceId: r.source_id as string,
    url: r.url as string | null,
    title: r.title as string,
    priceRm: r.price_rm as number,
    roomType: r.room_type as Listing["roomType"],
    propertyName: r.property_name as string | null,
    area: r.area as string | null,
    address: r.address as string | null,
    lat: r.lat as number,
    lng: r.lng as number,
    photos: (r.photos ?? []) as string[],
    furnished: r.furnished as string | null,
    availableFrom: r.available_from as string | null,
    gender: (r.gender ?? null) as Listing["gender"],
    minTermMonths: (r.min_term_months ?? null) as number | null,
    phone: (r.phone ?? null) as string | null,
    contactName: (r.contact_name ?? null) as string | null,
    notes: r.notes as string | null,
    firstSeen: r.first_seen as string,
    lastSeen: r.last_seen as string,
    isActive: r.is_active as boolean,
    isFav: !!r.is_fav,
  };
}

function listingToRow(l: Partial<Listing>): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  if (l.id !== undefined) row.id = l.id;
  if (l.source !== undefined) row.source = l.source;
  if (l.sourceId !== undefined) row.source_id = l.sourceId;
  if (l.url !== undefined) row.url = l.url;
  if (l.title !== undefined) row.title = l.title;
  if (l.priceRm !== undefined) row.price_rm = l.priceRm;
  if (l.roomType !== undefined) row.room_type = l.roomType;
  if (l.propertyName !== undefined) row.property_name = l.propertyName;
  if (l.area !== undefined) row.area = l.area;
  if (l.address !== undefined) row.address = l.address;
  if (l.lat !== undefined) row.lat = l.lat;
  if (l.lng !== undefined) row.lng = l.lng;
  if (l.photos !== undefined) row.photos = l.photos;
  if (l.furnished !== undefined) row.furnished = l.furnished;
  if (l.availableFrom !== undefined) row.available_from = l.availableFrom;
  if (l.gender !== undefined) row.gender = l.gender;
  if (l.minTermMonths !== undefined) row.min_term_months = l.minTermMonths;
  if (l.phone !== undefined) row.phone = l.phone;
  if (l.contactName !== undefined) row.contact_name = l.contactName;
  if (l.notes !== undefined) row.notes = l.notes;
  if (l.firstSeen !== undefined) row.first_seen = l.firstSeen;
  if (l.lastSeen !== undefined) row.last_seen = l.lastSeen;
  if (l.isActive !== undefined) row.is_active = l.isActive;
  if (l.isFav !== undefined) row.is_fav = l.isFav;
  return row;
}

const pageOrder = {
  listings: ["id"],
  price_history: ["id"],
  outreach: ["listing_id"],
  walk_cache: ["listing_id", "station_id"],
} as const;

/** Supabase projects can set a lower row limit than the requested page size. */
async function selectAll(
  client: SupabaseClient,
  table: keyof typeof pageOrder,
  columns: string,
  sourceIds?: string[]
): Promise<Record<string, unknown>[]> {
  const page = 1000;
  const out: Record<string, unknown>[] = [];
  let total: number | null = null;
  do {
    const from = out.length;
    let query = client.from(table).select(columns, from === 0 ? { count: "exact" } : {});
    if (sourceIds) query = query.in("source_id", sourceIds);
    for (const column of pageOrder[table]) query = query.order(column);
    const { data, count, error } = await query.range(from, from + page - 1);
    if (error) throw error;
    if (!data?.length) break;
    if (from === 0) total = count;
    out.push(...(data as unknown as Record<string, unknown>[]));
  } while (total === null || out.length < total);
  return out;
}

function makeSupabaseDb(client: SupabaseClient): Db {
  return {
    async listListings() {
      const data = await selectAll(client, "listings", "*");
      return data.map(rowToListing);
    },

    async upsertListings(rows) {
      if (!rows.length) return { created: 0, updated: 0 };
      // Read only the batch's keys to compare prices and preserve existing metadata.
      const existing = (await selectAll(
        client,
        "listings",
        "id, source, source_id, price_rm, first_seen, phone, contact_name",
        rows.map((row) => row.sourceId)
      )) as {
        id: string;
        source: string;
        source_id: string;
        price_rm: number;
        first_seen: string;
        phone: string | null;
        contact_name: string | null;
      }[];
      const byKey = new Map(existing.map((r) => [`${r.source}|${r.source_id}`, r]));
      const pricePoints: PricePoint[] = [];
      let created = 0,
        updated = 0;
      const payload = rows.map((row) => {
        // Omit these columns on every row so conflict updates leave them to
        // the operator and inserts use the schema defaults.
        const details = { ...row, isActive: undefined, isFav: undefined };
        const prev = byKey.get(`${row.source}|${row.sourceId}`);
        if (prev) {
          updated++;
          if (prev.price_rm !== row.priceRm) {
            pricePoints.push({ listingId: prev.id, priceRm: row.priceRm, seenAt: row.lastSeen });
          }
          return listingToRow({
            ...details,
            id: prev.id,
            firstSeen: prev.first_seen,
            phone: row.phone ?? prev.phone ?? null,
            contactName: row.contactName ?? prev.contact_name ?? null,
          });
        }
        created++;
        pricePoints.push({ listingId: row.id, priceRm: row.priceRm, seenAt: row.firstSeen });
        return listingToRow(details);
      });
      const { error } = await client
        .from("listings")
        .upsert(payload, { onConflict: "source,source_id" });
      if (error) throw error;
      if (pricePoints.length) await this.addPricePoints(pricePoints);
      return { created, updated };
    },

    async createListing(row) {
      const { error } = await client.from("listings").insert(listingToRow(row));
      if (error) throw error;
    },

    async updateListing(id, patch) {
      const { error } = await client.from("listings").update(listingToRow(patch)).eq("id", id);
      if (error) throw error;
    },

    async deleteListing(id) {
      const { error } = await client.from("listings").delete().eq("id", id);
      if (error) throw error;
    },

    async getWalkCache() {
      const data = (await selectAll(client, "walk_cache", "*")) as {
        listing_id: string;
        station_id: string;
        walk_min: number;
        meters: number;
        routed: boolean;
      }[];
      const cache: WalkCache = {};
      for (const r of data) {
        (cache[r.listing_id] ??= []).push({
          stationId: r.station_id,
          walkMin: r.walk_min,
          meters: r.meters,
          routed: r.routed,
        });
      }
      return cache;
    },

    async setWalkEntries(listingId, entries) {
      const { error } = await client.from("walk_cache").upsert(
        entries.map((e) => ({
          listing_id: listingId,
          station_id: e.stationId,
          walk_min: e.walkMin,
          meters: e.meters,
          routed: e.routed,
        })),
        { onConflict: "listing_id,station_id" }
      );
      if (error) throw error;
    },

    async clearWalkEntries(listingId) {
      const { error } = await client.from("walk_cache").delete().eq("listing_id", listingId);
      if (error) throw error;
    },

    async addPricePoints(points) {
      const { error } = await client.from("price_history").insert(
        points.map((p) => ({ listing_id: p.listingId, price_rm: p.priceRm, seen_at: p.seenAt }))
      );
      if (error) throw error;
    },

    async listPriceHistory() {
      const data = (await selectAll(client, "price_history", "*")) as {
        listing_id: string;
        price_rm: number;
        seen_at: string;
      }[];
      return data.map((r) => ({
        listingId: r.listing_id,
        priceRm: r.price_rm,
        seenAt: r.seen_at,
      }));
    },

    async listOutreach() {
      const data = await selectAll(client, "outreach", "*");
      return data.map((r) => ({
        listingId: r.listing_id as string,
        status: r.status as Outreach["status"],
        channel: (r.channel ?? null) as Outreach["channel"],
        contactedAt: (r.contacted_at ?? null) as string | null,
        viewingAt: (r.viewing_at ?? null) as string | null,
        agreedRm: (r.agreed_rm ?? null) as number | null,
        utilities: (r.utilities ?? null) as string | null,
        commuteMinOverride: (r.commute_min_override ?? null) as number | null,
        deadReason: (r.dead_reason ?? null) as string | null,
        notes: (r.notes ?? "") as string,
        updatedAt: r.updated_at as string,
      }));
    },

    async upsertOutreach(row) {
      const { error } = await client.from("outreach").upsert(
        {
          listing_id: row.listingId,
          status: row.status,
          channel: row.channel,
          contacted_at: row.contactedAt,
          viewing_at: row.viewingAt,
          agreed_rm: row.agreedRm,
          utilities: row.utilities,
          commute_min_override: row.commuteMinOverride,
          dead_reason: row.deadReason,
          notes: row.notes,
          updated_at: row.updatedAt,
        },
        { onConflict: "listing_id" }
      );
      if (error) throw error;
    },

    async deleteOutreach(listingId) {
      const { error } = await client.from("outreach").delete().eq("listing_id", listingId);
      if (error) throw error;
    },
  };
}

/* ------------------------------- export ------------------------------- */

let db: Db;
const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_KEY;
if (url && key) {
  db = makeSupabaseDb(createClient(url, key, { auth: { persistSession: false } }));
} else {
  db = fileDb;
}

export { db };
export const dbBackend = url && key ? "supabase" : "file";
