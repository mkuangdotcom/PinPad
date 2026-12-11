-- Run against a disposable PostgreSQL database after applying supabase/schema.sql.
begin;
set local plpgsql.check_asserts = on;
do $$
declare
  item jsonb := '{"id":"fictional-price-a","source":"ibilik","source_id":"fixture-a",
    "title":"Fictional room","room_type":"small","price_rm":875,"lat":3.15,"lng":101.71,
    "photos":[],"first_seen":"2026-01-01T00:00:00Z","last_seen":"2026-01-01T00:00:00Z"}';
  changed jsonb := item || '{"id":"different-adapter-id","price_rm":900,
    "first_seen":"2026-02-01T00:00:00Z","last_seen":"2026-02-01T00:00:00Z",
    "is_active":true,"is_fav":false}';
  another jsonb := item || '{"id":"fictional-price-b","source_id":"fixture-0"}';
  observed public.listings;
begin
  assert not has_function_privilege('anon', 'public.save_scraped_listings(jsonb)', 'execute');
  assert not has_function_privilege('authenticated', 'public.save_scraped_listings(jsonb)', 'execute');
  assert has_function_privilege('service_role', 'public.save_scraped_listings(jsonb)', 'execute');

  perform public.save_scraped_listings(jsonb_build_array(item));
  update public.listings set is_active = false, is_fav = true where id = item->>'id';
  alter table public.price_history add constraint fixture_reject_price
    check (listing_id <> 'fictional-price-a' or price_rm <> 900) not valid;
  begin
    perform public.save_scraped_listings(jsonb_build_array(another, changed));
    raise exception 'Expected the history write to fail';
  exception when check_violation then
    null;
  end;
  assert (select price_rm = 875 from public.listings where id = item->>'id');
  assert not exists (select from public.listings where id = another->>'id');
  assert not exists (select from public.price_history where listing_id = another->>'id');
  alter table public.price_history drop constraint fixture_reject_price;

  perform public.save_scraped_listings(jsonb_build_array(another, changed));
  perform public.save_scraped_listings(jsonb_build_array(another, changed));
  -- Replaying an older price must not undo the latest observation.
  perform public.save_scraped_listings(jsonb_build_array(item));
  select * into strict observed from public.listings where source_id = 'fixture-a' and source = 'ibilik';
  assert observed.id = item->>'id' and observed.first_seen = (item->>'first_seen')::timestamptz;
  assert observed.price_rm = 900 and not observed.is_active and observed.is_fav;
  assert (select array_agg(price_rm order by id) = array[875,900]::numeric[]
          from public.price_history where listing_id = observed.id);
  assert (select count(*) = 1 from public.price_history where listing_id = another->>'id');
  begin
    perform public.save_scraped_listings(jsonb_build_array(item || '{"source_id":"unrelated"}'));
    raise exception 'Expected the conflicting identifier to be rejected';
  exception when unique_violation then
    null;
  end;
  assert not exists (select from public.listings where source_id = 'unrelated' and source = 'ibilik');
end;
$$;
rollback;
