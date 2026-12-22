-- Harden the existing payment ledger without rewriting receipts or the M1 baseline.
begin;

alter table public.orders add column payment_revision bigint not null default 0
  check (payment_revision >= 0);
alter table public.payments add column expected_balance_paise bigint;
alter table public.payments add constraint payments_valid_date
  check (payment_date between date '0001-01-01' and date '9999-12-31');
alter table public.payments add constraint payments_full_balance_amount
  check (expected_balance_paise is null or
    (supersedes_id is null and expected_balance_paise = amount_paise and amount_paise > 0));

-- A pickup cannot retain a delivery expectation, even when the order editor
-- changes the fulfillment method through the original save_order RPC.
update public.orders set cash_on_delivery = false, payment_revision = payment_revision + 1
where fulfillment = 'pickup' and cash_on_delivery;
alter table public.orders add constraint orders_cash_on_delivery_requires_delivery
  check (not cash_on_delivery or fulfillment = 'delivery');
create function private.clear_pickup_cod() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.fulfillment = 'pickup' and new.cash_on_delivery then
    new.cash_on_delivery := false;
    new.payment_revision := old.payment_revision + 1;
  end if;
  return new;
end $$;
revoke all on function private.clear_pickup_cod() from public, anon, authenticated, service_role;
create trigger clear_pickup_cod before update of fulfillment on public.orders
  for each row execute function private.clear_pickup_cod();

create or replace function public.record_payment(payload jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  payment_id uuid;
  oid uuid;
  amount bigint;
  payment_method text;
  paid_on date;
  previous_id uuid;
  reason text;
  expected_balance bigint;
  existing public.payments%rowtype;
  current_balance bigint;
  current_paid bigint;
  replaced_amount bigint := 0;
begin
  if not private.is_owner() then
    raise exception 'Owner access required' using errcode = '42501';
  end if;
  if jsonb_typeof(payload) is distinct from 'object'
    or jsonb_typeof(payload->'amount_paise') is distinct from 'number'
    or (payload->>'expected_balance_paise' is not null
      and jsonb_typeof(payload->'expected_balance_paise') is distinct from 'number')
    or coalesce(payload->>'payment_date', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception 'Invalid payment details' using errcode = '22023';
  end if;

  payment_id := (payload->>'id')::uuid;
  oid := (payload->>'order_id')::uuid;
  amount := (payload->>'amount_paise')::bigint;
  payment_method := payload->>'method';
  paid_on := (payload->>'payment_date')::date;
  previous_id := (payload->>'supersedes_id')::uuid;
  reason := nullif(trim(payload->>'correction_reason'), '');
  expected_balance := (payload->>'expected_balance_paise')::bigint;
  if payment_id is null or oid is null or amount is null
    or amount < 0 or amount > 3100000000
    or paid_on not between date '0001-01-01' and (now() at time zone 'Asia/Kolkata')::date
    or (payment_method is not null and payment_method not in ('cash', 'upi', 'other'))
    or (previous_id is null and (amount = 0 or reason is not null))
    or (previous_id is not null and (reason is null or length(reason) > 500))
    or (expected_balance is not null and (previous_id is not null or expected_balance <> amount or amount = 0)) then
    raise exception 'Invalid payment details' using errcode = '22023';
  end if;

  perform 1 from public.orders where id = oid for update;
  if not found then raise exception 'Order not found' using errcode = '22023'; end if;

  -- Resolve a retry before rechecking current balance or correction state.
  select * into existing from public.payments where id = payment_id;
  if found then
    if existing.order_id = oid and existing.amount_paise = amount
      and existing.method is not distinct from payment_method
      and existing.payment_date = paid_on
      and existing.supersedes_id is not distinct from previous_id
      and existing.correction_reason is not distinct from reason
      and existing.expected_balance_paise is not distinct from expected_balance then
      return payment_id;
    end if;
    raise exception 'Payment request already used' using errcode = '23505';
  end if;

  if previous_id is not null then
    select amount_paise into replaced_amount from public.payments where id = previous_id and order_id = oid;
    if not found then
      raise exception 'Payment does not belong to this order' using errcode = '22023';
    end if;
    if exists (select 1 from public.payments where supersedes_id = previous_id) then
      raise exception 'Payment changed elsewhere' using errcode = '40001';
    end if;
  end if;

  select balance_paise, paid_paise into current_balance, current_paid
  from public.order_payment_summary where order_id = oid;
  if expected_balance is not null and current_balance is distinct from expected_balance then
    raise exception 'Order balance changed elsewhere' using errcode = '40001';
  end if;
  -- PostgREST returns numbers to JavaScript. Prevent an effective ledger total
  -- from exceeding the exact integer range; corrections decreasing it remain valid.
  if current_paid::numeric - replaced_amount + amount > 9007199254740991
    and amount > replaced_amount then
    raise exception 'Payment total exceeds supported precision' using errcode = '22003';
  end if;

  insert into public.payments(id, order_id, amount_paise, method, payment_date,
    supersedes_id, correction_reason, recorded_by, expected_balance_paise)
  values (payment_id, oid, amount, payment_method, paid_on, previous_id, reason, auth.uid(), expected_balance);
  -- Writing a separate version also prevents stale repeatable-read transactions
  -- from recording another receipt against the same old balance.
  update public.orders set payment_revision = payment_revision + 1 where id = oid;
  return payment_id;
end $$;
revoke all on function public.record_payment(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.record_payment(jsonb) to authenticated;

-- Version the independent payment expectation so a delayed checkbox request
-- cannot overwrite a newer toggle or resurrect one cleared by an order edit.
drop function public.set_cash_on_delivery(uuid, boolean);
create function public.set_cash_on_delivery(oid uuid, expected boolean, expected_revision bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare current_order public.orders%rowtype;
begin
  if not private.is_owner() then
    raise exception 'Owner access required' using errcode = '42501';
  end if;
  if expected is null or expected_revision is null or expected_revision < 0 then
    raise exception 'Invalid payment expectation' using errcode = '22023';
  end if;
  select * into current_order from public.orders where id = oid for update;
  if not found or (expected and current_order.fulfillment <> 'delivery') then
    raise exception 'A delivery order is required' using errcode = '22023';
  end if;
  if current_order.cash_on_delivery = expected then return; end if;
  if current_order.payment_revision <> expected_revision then
    raise exception 'Payment expectation changed elsewhere' using errcode = '40001';
  end if;
  update public.orders set cash_on_delivery = expected, payment_revision = payment_revision + 1
  where id = oid;
end $$;
revoke all on function public.set_cash_on_delivery(uuid, boolean, bigint) from public, anon, authenticated, service_role;
grant execute on function public.set_cash_on_delivery(uuid, boolean, bigint) to authenticated;

-- One statement per read keeps the derived balance, complete correction chain,
-- and payment revision in the same MVCC snapshot. RLS applies to every source.
create function public.get_order_payments(oid uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'summary', to_jsonb(s),
    'payment_revision', o.payment_revision,
    'history', coalesce((select jsonb_agg(to_jsonb(p) order by p.recorded_at desc, p.id)
      from public.payments p where p.order_id = oid), '[]'::jsonb))
  from public.order_payment_summary s join public.orders o on o.id = s.order_id
  where s.order_id = oid;
$$;
revoke all on function public.get_order_payments(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_order_payments(uuid) to authenticated;

create function public.list_payment_summaries() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(s) order by s.order_id), '[]'::jsonb)
  from public.order_payment_summary s;
$$;
revoke all on function public.list_payment_summaries() from public, anon, authenticated, service_role;
grant execute on function public.list_payment_summaries() to authenticated;

commit;
