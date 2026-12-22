-- Apply to a dedicated synthetic-data Supabase project first.
create table public.owner_account (
  singleton boolean primary key default true check (singleton),
  user_id uuid not null unique references auth.users(id)
);

create schema if not exists private;
create function private.is_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.owner_account where user_id = auth.uid());
$$;
revoke all on function private.is_owner() from public, anon, authenticated, service_role;
grant usage on schema private to authenticated;
grant execute on function private.is_owner() to authenticated;

create table public.customers (
  id uuid primary key,
  name text not null check (length(trim(name)) between 1 and 150),
  phone text not null check (length(trim(phone)) between 1 and 40),
  phone_normalized text generated always as (regexp_replace(phone, '[^0-9]', '', 'g')) stored,
  created_at timestamptz not null default now()
);
create index customers_phone_idx on public.customers(phone_normalized);
create index customers_name_idx on public.customers(lower(name));

create table public.orders (
  id uuid primary key,
  customer_id uuid references public.customers(id),
  source text not null check (source in ('phone','whatsapp','other','website')),
  status text not null default 'draft' check (status in ('draft','inquiry','confirmed','preparing','ready','completed','cancelled')),
  requested_date date,
  due_date date,
  fulfillment_time time(0),
  occasion text not null default '',
  fulfillment text not null check (fulfillment in ('pickup','delivery')),
  delivery_address text not null default '',
  delivery_fee_paise bigint not null default 0 check (delivery_fee_paise between 0 and 100000000),
  reviewed_at timestamptz,
  transcript text not null default '',
  revision integer not null default 0 check (revision >= 0),
  schedule_revision integer not null default 0 check (schedule_revision >= 0),
  last_request_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status not in ('confirmed','preparing','ready','completed') or (customer_id is not null and due_date is not null)),
  check (fulfillment = 'delivery' or delivery_fee_paise = 0),
  check (fulfillment_time is null or extract(second from fulfillment_time) = 0)
);
create index orders_customer_idx on public.orders(customer_id);
create index orders_status_date_idx on public.orders(status, due_date, fulfillment_time);

create table public.cake_items (
  id uuid primary key,
  order_id uuid not null references public.orders(id) on delete cascade,
  position integer not null check (position >= 0),
  flavour text not null default '',
  weight_kg numeric(6,3) check (weight_kg > 0 and weight_kg <= 100),
  design text not null default '',
  inscription text not null default '',
  notes text not null default '',
  tier text check (tier in ('simple','standard','special')),
  base_price_paise bigint check (base_price_paise between 0 and 100000000),
  price_paise bigint check (price_paise between 0 and 100000000),
  prepared boolean not null default false
);
create index cake_items_order_idx on public.cake_items(order_id, position);

create table public.checklist_items (
  id uuid primary key,
  cake_item_id uuid not null references public.cake_items(id) on delete cascade,
  position integer not null check (position >= 0),
  label text not null check (length(trim(label)) between 1 and 500),
  type text not null check (type in ('ingredient','decoration','requirement','question')),
  done boolean not null default false,
  note text not null default ''
);
create index checklist_cake_idx on public.checklist_items(cake_item_id, position);

create table public.cake_references (
  id uuid primary key default gen_random_uuid(),
  cake_item_id uuid not null references public.cake_items(id) on delete cascade,
  storage_path text not null unique,
  created_at timestamptz not null default now()
);
create index cake_references_cake_idx on public.cake_references(cake_item_id);

create table public.rate_card (
  id uuid primary key default gen_random_uuid(),
  weight_kg numeric(6,3) not null check (weight_kg > 0),
  tier text not null check (tier in ('simple','standard','special')),
  base_price_paise bigint not null check (base_price_paise >= 0),
  active boolean not null default true,
  approved_for_public boolean not null default false,
  unique(weight_kg, tier)
);

create table public.reminders (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id),
  schedule_revision integer not null,
  kind text not null check (kind in ('preceding_evening','urgent','inquiry','day_of','pickup')),
  scheduled_at timestamptz not null,
  state text not null default 'pending' check (state in ('pending','claimed','accepted','failed','invalidated')),
  channel text not null default 'web_push',
  idempotency_key text not null unique,
  attempts integer not null default 0 check (attempts >= 0),
  next_attempt_at timestamptz,
  claimed_at timestamptz,
  accepted_at timestamptz,
  acknowledged_at timestamptz,
  last_error text,
  created_at timestamptz not null default now()
);
create index reminders_due_idx on public.reminders(state, scheduled_at, next_attempt_at);
create index reminders_order_idx on public.reminders(order_id);

create table public.push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references auth.users(id),
  p256dh text not null,
  auth_secret text not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  last_accepted_at timestamptz,
  last_error text
);

-- Explicitly clear all inherited/default object grants for the app's tables.
-- Disabling automatic Data API grants does not clear every Postgres privilege.
-- Client reads are owner-scoped; order mutations go through the atomic RPC.
grant usage on schema public to authenticated;
do $$
declare table_name text;
begin
  foreach table_name in array array['owner_account','customers','orders','cake_items','checklist_items','cake_references','rate_card','reminders','push_subscriptions'] loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', table_name);
    execute format('create policy owner_read on public.%I for select to authenticated using ((select private.is_owner()))', table_name);
  end loop;
end $$;
-- Only M1's actual read paths are exposed. Rate card and attachment metadata
-- stay private until their dedicated workflows are implemented.
grant select on public.owner_account, public.customers, public.orders,
  public.cake_items, public.checklist_items, public.reminders,
  public.push_subscriptions to authenticated;
-- Registration is an upsert; disabling a device is an update, not a delete.
grant insert, update on public.push_subscriptions to authenticated;
create policy owner_subscription_insert on public.push_subscriptions for insert to authenticated with check ((select private.is_owner()) and user_id = auth.uid());
create policy owner_subscription_update on public.push_subscriptions for update to authenticated using ((select private.is_owner()) and user_id = auth.uid()) with check ((select private.is_owner()) and user_id = auth.uid());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cake-references', 'cake-references', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
create policy owner_reference_read on storage.objects for select to authenticated using (bucket_id = 'cake-references' and (select private.is_owner()));
create policy owner_reference_upload on storage.objects for insert to authenticated with check (bucket_id = 'cake-references' and (select private.is_owner()));
create policy owner_reference_delete on storage.objects for delete to authenticated using (bucket_id = 'cake-references' and (select private.is_owner()));

-- Save an entire order using stable cake/checklist IDs and optimistic concurrency.
-- The request ID prevents duplicate retries; the order row lock serializes revisions.
create function public.save_order(payload jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  oid uuid := (payload->>'id')::uuid;
  rid uuid := (payload->>'request_id')::uuid;
  customer uuid := (payload->'customer'->>'id')::uuid;
  target_status text := payload->>'status';
  target_date date := (payload->>'due_date')::date;
  target_time time := (payload->>'fulfillment_time')::time;
  previous public.orders%rowtype;
  next_revision integer;
  next_schedule integer;
  cake jsonb;
  req jsonb;
  cake_id uuid;
  item_position integer := 0;
  req_position integer;
  due_at timestamptz;
  kind text;
  current_active boolean;
  previous_active boolean;
  reschedule boolean;
begin
  if not private.is_owner() then raise exception 'Owner access required' using errcode = '42501'; end if;
  if oid is null or rid is null or target_status is null or payload->>'revision' is null then raise exception 'Missing order fields'; end if;
  if jsonb_typeof(payload->'cakes') is distinct from 'array' or jsonb_array_length(payload->'cakes') > 30 then raise exception 'Invalid cake list'; end if;
  -- Create a minimal draft to acquire its row lock, including concurrent creates.
  insert into public.orders(id, source, fulfillment) values (oid, payload->>'source', 'pickup') on conflict (id) do nothing;
  select * into previous from public.orders where id = oid for update;
  if previous.last_request_id = rid then return previous.revision; end if;
  if previous.revision <> (payload->>'revision')::integer then raise exception 'Order changed elsewhere. Reopen it before saving.' using errcode = '40001'; end if;
  if previous.status in ('completed','cancelled') then raise exception 'This order is closed'; end if;
  if not (
    (previous.status = 'draft' and target_status in ('draft','confirmed','cancelled')) or
    (previous.status = 'inquiry' and target_status in ('inquiry','confirmed','cancelled')) or
    (previous.status in ('confirmed','preparing') and target_status in (previous.status,'preparing','ready','completed','cancelled')) or
    (previous.status = 'ready' and target_status in ('ready','preparing','completed','cancelled'))
  ) then raise exception 'Invalid status transition'; end if;
  current_active := target_status in ('confirmed','preparing','ready');
  previous_active := previous.status in ('confirmed','preparing','ready');
  if (current_active or target_status = 'completed') and (customer is null or target_date is null or jsonb_array_length(payload->'cakes') = 0) then raise exception 'Confirmed orders need customer, date and cake'; end if;
  if customer is not null then
    insert into public.customers(id, name, phone) values (customer, payload->'customer'->>'name', payload->'customer'->>'phone') on conflict (id) do nothing;
  end if;
  if (select count(distinct x->>'id') from jsonb_array_elements(payload->'cakes') x) <> jsonb_array_length(payload->'cakes') then raise exception 'Duplicate cake IDs'; end if;
  for cake in select value from jsonb_array_elements(payload->'cakes') loop
    cake_id := (cake->>'id')::uuid;
    if exists (select 1 from public.cake_items where id = cake_id and order_id <> oid) then raise exception 'Cake belongs to another order'; end if;
    insert into public.cake_items(id, order_id, position, flavour, weight_kg, design, inscription, notes, tier, base_price_paise, price_paise, prepared)
    values(cake_id, oid, item_position, cake->>'flavour', (cake->>'weight_kg')::numeric, cake->>'design', cake->>'inscription', cake->>'notes', cake->>'tier', (cake->>'base_price_paise')::bigint, (cake->>'price_paise')::bigint, (cake->>'prepared')::boolean)
    on conflict (id) do update set position=excluded.position, flavour=excluded.flavour, weight_kg=excluded.weight_kg, design=excluded.design, inscription=excluded.inscription, notes=excluded.notes, tier=excluded.tier, base_price_paise=excluded.base_price_paise, price_paise=excluded.price_paise, prepared=excluded.prepared
    where cake_items.order_id = oid;
    if not found then raise exception 'Cake belongs to another order'; end if;
    item_position := item_position + 1;
    if jsonb_typeof(cake->'requirements') is distinct from 'array' or jsonb_array_length(cake->'requirements') > 100 then raise exception 'Invalid requirement list'; end if;
    if (select count(distinct x->>'id') from jsonb_array_elements(cake->'requirements') x) <> jsonb_array_length(cake->'requirements') then raise exception 'Duplicate requirement IDs'; end if;
    req_position := 0;
    for req in select value from jsonb_array_elements(cake->'requirements') loop
      insert into public.checklist_items(id, cake_item_id, position, label, type, done, note)
      values ((req->>'id')::uuid, cake_id, req_position, req->>'label', req->>'type', (req->>'done')::boolean, req->>'note')
      on conflict (id) do update set position=excluded.position, label=excluded.label, type=excluded.type, done=excluded.done, note=excluded.note
      where checklist_items.cake_item_id = cake_id;
      if not found then raise exception 'Requirement belongs to another cake'; end if;
      req_position := req_position + 1;
    end loop;
    delete from public.checklist_items where cake_item_id = cake_id and id not in (select (x->>'id')::uuid from jsonb_array_elements(cake->'requirements') x);
  end loop;
  delete from public.cake_items where order_id = oid and id not in (select (x->>'id')::uuid from jsonb_array_elements(payload->'cakes') x);
  if target_status in ('ready','completed') and (not exists(select 1 from public.cake_items where order_id=oid) or exists(select 1 from public.cake_items where order_id=oid and not prepared)) then raise exception 'Every cake must be prepared first'; end if;
  reschedule := current_active and (not previous_active or previous.due_date is distinct from target_date or previous.fulfillment_time is distinct from target_time);
  next_schedule := previous.schedule_revision + case when reschedule then 1 else 0 end;
  next_revision := previous.revision + 1;
  update public.orders set customer_id=customer, source=payload->>'source', status=target_status,
    requested_date=(payload->>'requested_date')::date, due_date=target_date, fulfillment_time=target_time, occasion=payload->>'occasion',
    fulfillment=payload->>'fulfillment', delivery_address=payload->>'delivery_address', delivery_fee_paise=(payload->>'delivery_fee_paise')::bigint,
    reviewed_at=(payload->>'reviewed_at')::timestamptz, transcript=payload->>'transcript', revision=next_revision, schedule_revision=next_schedule,
    last_request_id=rid, updated_at=now() where id=oid;
  if reschedule or target_status in ('completed','cancelled') then
    update public.reminders set state='invalidated' where order_id=oid and state in ('pending','claimed','failed');
  end if;
  if reschedule then
    due_at := ((target_date - 1) + time '18:00') at time zone 'Asia/Kolkata';
    kind := 'preceding_evening';
    if due_at <= now() then due_at := now(); kind := 'urgent'; end if;
    insert into public.reminders(order_id, schedule_revision, kind, scheduled_at, idempotency_key)
    values (oid, next_schedule, kind, due_at, oid::text || ':' || next_schedule::text || ':' || kind);
  end if;
  return next_revision;
end $$;
revoke all on function public.save_order(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.save_order(jsonb) to authenticated;
