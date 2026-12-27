-- Day 7: preserve existing statuses and payment records, simplify future transitions.
-- Run as one transaction on the development database. Existing rows are unchanged.
begin;

-- Audit status transitions without storing a redundant copy of cake/payment data.
-- The request ID also allows safe replay after a lost response.
create table public.order_status_history (
  order_id uuid not null references public.orders(id) on delete cascade,
  request_id uuid not null,
  from_status text not null,
  to_status text not null,
  revision integer not null,
  changed_at timestamptz not null default now(),
  primary key (order_id, request_id)
);
alter table public.order_status_history enable row level security;
revoke all on public.order_status_history from public, anon, authenticated, service_role;
grant select on public.order_status_history to authenticated;
create policy owner_read on public.order_status_history for select to authenticated
  using ((select private.is_owner()));

create function private.audit_order_status() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status is distinct from old.status then
    insert into public.order_status_history(order_id, request_id, from_status, to_status, revision)
    values (new.id, new.last_request_id, old.status, new.status, new.revision);
  end if;
  return new;
end $$;
revoke all on function private.audit_order_status() from public, anon, authenticated, service_role;
create trigger audit_order_status after update of status on public.orders
  for each row execute function private.audit_order_status();

-- Keep the existing atomic save RPC and its grants. Prevent entry into legacy
-- Preparing/Ready states; allow ordinary edits of pre-existing legacy rows.
-- Older clients can still close orders, with the same audit and reminder rules.
create or replace function public.save_order(payload jsonb) returns integer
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
    (previous.status in ('confirmed','preparing','ready') and target_status in (previous.status,'confirmed','completed','cancelled'))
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

-- Narrow action: never rewrite order details or payment records.
create function public.change_order_status(
  oid uuid, expected_revision integer, target_status text, rid uuid
) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  previous public.orders%rowtype;
  prior public.order_status_history%rowtype;
  next_revision integer;
  next_schedule integer;
  due_at timestamptz;
  reminder_kind text;
begin
  if not private.is_owner() then
    raise exception 'Owner access required' using errcode = '42501';
  end if;
  if oid is null or rid is null or expected_revision is null or expected_revision < 0
      or target_status is null or target_status not in ('completed','cancelled','confirmed') then
    raise exception 'Invalid status request' using errcode = '22023';
  end if;
  select * into previous from public.orders where id=oid for update;
  if not found then raise exception 'Order not found' using errcode = '22023'; end if;

  -- Check previously committed request before revision comparison; a replay
  -- never applies a transition twice, even after a subsequent transition.
  select * into prior from public.order_status_history where order_id=oid and request_id=rid;
  if found then
    if prior.to_status <> target_status or prior.revision <> expected_revision + 1 then
      raise exception 'Status request already used' using errcode = '22023';
    end if;
    return prior.revision;
  end if;
  if previous.last_request_id = rid then
    raise exception 'Status request already used' using errcode = '22023';
  end if;
  if previous.revision <> expected_revision then
    raise exception 'Order changed elsewhere' using errcode = '40001';
  end if;
  if not (
    (previous.status in ('confirmed','preparing','ready') and target_status in ('completed','cancelled'))
    or (previous.status in ('draft','inquiry') and target_status='cancelled')
    or (previous.status='completed' and target_status='confirmed')
  ) then raise exception 'Invalid status transition' using errcode = '22023'; end if;
  if target_status in ('confirmed','completed') and (
      previous.customer_id is null or previous.due_date is null or
      not exists(select 1 from public.cake_items where order_id=oid)
  ) then raise exception 'Confirmed orders need customer, date and cake' using errcode = '22023'; end if;

  next_revision := previous.revision + 1;
  next_schedule := previous.schedule_revision + case when target_status='confirmed' then 1 else 0 end;
  update public.orders set status=target_status, revision=next_revision,
    schedule_revision=next_schedule, last_request_id=rid, updated_at=now() where id=oid;
  update public.reminders set state='invalidated'
    where order_id=oid and state in ('pending','claimed','failed');
  if target_status='confirmed' then
    due_at := ((previous.due_date - 1) + time '18:00') at time zone 'Asia/Kolkata';
    reminder_kind := 'preceding_evening';
    if due_at <= now() then due_at := now(); reminder_kind := 'urgent'; end if;
    insert into public.reminders(order_id, schedule_revision, kind, scheduled_at, idempotency_key)
    values (oid, next_schedule, reminder_kind, due_at, oid::text || ':' || next_schedule::text || ':' || reminder_kind);
  end if;
  return next_revision;
end $$;
revoke all on function public.change_order_status(uuid, integer, text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.change_order_status(uuid, integer, text, uuid) to authenticated;

commit;
