-- Stay: run this once in the Supabase SQL editor (Dashboard → SQL → New query).
-- The app and scraper connect with the service-role key, which bypasses RLS;
-- RLS is enabled with no public policies so the anon key can read nothing.

create table if not exists listings (
  id             text primary key,
  source         text not null,
  source_id      text not null,
  url            text,
  title          text not null,
  price_rm       numeric not null,
  room_type      text not null default 'unknown',
  property_name  text,
  area           text,
  address        text,
  lat            double precision not null,
  lng            double precision not null,
  pin_precision  text,     -- 'area' = source pin is an area centre (no station walk); 'manual' = moved by hand
  photos         jsonb not null default '[]',
  furnished      text,
  available_from text,
  gender         text,     -- 'female' | 'male' | null (no restriction stated)
  min_term_months integer, -- minimum tenancy; 1 = short-term ok, null = not stated
  phone          text,     -- lister contact, normalized +60…
  contact_name   text,     -- lister/agent name when the source shows one
  notes          text,
  first_seen     timestamptz not null,
  last_seen      timestamptz not null,
  is_active      boolean not null default true,
  is_fav         boolean not null default false, -- user's shortlist star
  unique (source, source_id)
);

create index if not exists listings_active_idx on listings (is_active);
create index if not exists listings_source_idx on listings (source);

create table if not exists price_history (
  id         bigint generated always as identity primary key,
  listing_id text not null,
  price_rm   numeric not null,
  seen_at    timestamptz not null
);

create index if not exists price_history_listing_idx on price_history (listing_id);

create table if not exists walk_cache (
  listing_id text not null,
  station_id text not null,
  walk_min   real not null,
  meters     integer not null,
  routed     boolean not null default false,
  primary key (listing_id, station_id)
);

-- upgrades for databases created before these columns existed (no-ops on fresh ones)
alter table listings add column if not exists gender text;
alter table listings add column if not exists min_term_months integer;
alter table listings add column if not exists is_fav boolean not null default false;
alter table listings add column if not exists phone text;
alter table listings add column if not exists contact_name text;
alter table listings add column if not exists pin_precision text;

-- outreach tracker: one row per listing you've contacted (or queued)
create table if not exists outreach (
  listing_id           text primary key,
  status               text not null,  -- contacted | replied | viewing | contract | dead
  channel              text,           -- whatsapp | phone | sms | portal | other
  contacted_at         date,
  viewing_at           timestamptz,
  agreed_rm            numeric,        -- negotiated rent when it differs from asking
  utilities            text,           -- "wifi+water incl, electric metered"
  commute_min_override integer,        -- manual door-to-door override
  dead_reason          text,           -- why the lead died (status = dead)
  notes                text not null default '',
  updated_at           timestamptz not null
);

alter table outreach add column if not exists dead_reason text;

alter table listings enable row level security;
alter table price_history enable row level security;
alter table walk_cache enable row level security;
alter table outreach enable row level security;

-- A failed history entry must roll back the price change in the same request.
-- Only the private scraper calls this function. It runs with the caller's privileges.
begin;
create or replace function public.save_scraped_listings(batch jsonb)
returns table (created integer, updated integer)
language plpgsql security invoker set search_path = ''
as $$
declare
  item public.listings;
  previous public.listings;
begin
  created := 0;
  updated := 0;
  -- Acquire locks in the same order across overlapping refreshes.
  for item in
    select * from jsonb_populate_recordset(null::public.listings, batch)
    order by source, source_id, last_seen
  loop
    insert into public.listings (
      id, source, source_id, url, title, price_rm, room_type, property_name, area,
      address, lat, lng, pin_precision, photos, furnished, available_from, gender, min_term_months,
      phone, contact_name, notes, first_seen, last_seen
    ) values (
      item.id, item.source, item.source_id, item.url, item.title, item.price_rm,
      item.room_type, item.property_name, item.area, item.address, item.lat, item.lng,
      item.pin_precision, item.photos, item.furnished, item.available_from, item.gender, item.min_term_months,
      item.phone, item.contact_name, item.notes, item.first_seen, item.last_seen
    ) on conflict do nothing;

    if found then
      created := created + 1;
      insert into public.price_history(listing_id, price_rm, seen_at)
      values (item.id, item.price_rm, item.first_seen);
    else
      -- An identical concurrent insert can conflict on either unique index.
      -- Only update the row that matches the source identity.
      select * into previous from public.listings
      where source = item.source and source_id = item.source_id for update;
      if not found then
        raise unique_violation using message = 'Listing ID could not be matched to its source record';
      end if;
      updated := updated + 1;
      if item.last_seen < previous.last_seen then continue; end if;

      update public.listings set
        url = item.url, title = item.title, price_rm = item.price_rm,
        room_type = item.room_type, property_name = item.property_name, area = item.area,
        address = item.address,
        lat = case when previous.pin_precision = 'manual' then previous.lat else item.lat end,
        lng = case when previous.pin_precision = 'manual' then previous.lng else item.lng end,
        pin_precision = case when previous.pin_precision = 'manual' then 'manual' else item.pin_precision end,
        photos = item.photos,
        furnished = item.furnished, available_from = item.available_from, gender = item.gender,
        min_term_months = item.min_term_months, phone = coalesce(item.phone, previous.phone),
        contact_name = coalesce(item.contact_name, previous.contact_name),
        notes = item.notes, last_seen = item.last_seen
      where id = previous.id;
      if previous.price_rm is distinct from item.price_rm then
        insert into public.price_history(listing_id, price_rm, seen_at)
        values (previous.id, item.price_rm, item.last_seen);
      end if;
    end if;
  end loop;
  return next;
end;
$$;

revoke all on function public.save_scraped_listings(jsonb) from public, anon, authenticated;
grant execute on function public.save_scraped_listings(jsonb) to service_role;
notify pgrst, 'reload schema';
commit;
