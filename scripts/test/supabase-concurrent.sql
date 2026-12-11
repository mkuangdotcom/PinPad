-- On a fresh disposable database, run pgbench with -c 8 -j 8 -t 100 -D n=0.
-- Each client tries the same sequence of new IDs, including simultaneous inserts.
\set n :n + 1
select public.save_scraped_listings(jsonb_build_array(jsonb_build_object(
  'id', key, 'source', 'ibilik', 'source_id', key, 'title', 'Fictional room',
  'price_rm', 875, 'room_type', 'small', 'lat', 3.15, 'lng', 101.71,
  'photos', '[]'::jsonb, 'first_seen', '2026-01-01', 'last_seen', '2026-01-01'
))) from (select 'fictional-race-' || :n::text as key) as fixture;

select count(*) = 1 as one_price from public.price_history
where listing_id = 'fictional-race-' || :n::text \gset
\if not :one_price
  do $$ begin raise exception 'Expected exactly one price for a concurrent insert'; end $$;
\endif
