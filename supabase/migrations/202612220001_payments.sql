-- Manual receipts and corrections, independent of order fulfillment.
begin;

alter table public.orders add column cash_on_delivery boolean not null default false;

create table public.payments (
  id uuid primary key,
  order_id uuid not null references public.orders(id),
  amount_paise bigint not null check (amount_paise between 0 and 3100000000),
  method text check (method in ('cash', 'upi', 'other')),
  payment_date date not null,
  supersedes_id uuid unique,
  correction_reason text,
  recorded_at timestamptz not null default now(),
  recorded_by uuid not null,
  unique (order_id, id),
  foreign key (order_id, supersedes_id) references public.payments(order_id, id),
  check (supersedes_id is distinct from id),
  check (
    (supersedes_id is null and amount_paise > 0 and correction_reason is null)
    or (supersedes_id is not null and correction_reason is not null
      and length(trim(correction_reason)) between 1 and 500)
  )
);
create index payments_order_idx on public.payments(order_id, recorded_at, id);

alter table public.payments enable row level security;
revoke all on public.payments from public, anon, authenticated, service_role;
grant select on public.payments to authenticated;
create policy owner_read on public.payments for select to authenticated
  using ((select private.is_owner()));

-- Every correction is a new row replacing one current receipt version. Zero
-- means voided; the original amount, date, method and audit trail remain.
create function public.record_payment(payload jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  payment_id uuid := (payload->>'id')::uuid;
  oid uuid := (payload->>'order_id')::uuid;
  amount bigint := (payload->>'amount_paise')::bigint;
  payment_method text := payload->>'method';
  paid_on date := (payload->>'payment_date')::date;
  previous_id uuid := (payload->>'supersedes_id')::uuid;
  reason text := nullif(trim(payload->>'correction_reason'), '');
  existing public.payments%rowtype;
begin
  if not private.is_owner() then
    raise exception 'Owner access required' using errcode = '42501';
  end if;
  if payment_id is null or oid is null or amount is null or paid_on is null
    or amount < 0 or amount > 3100000000
    or paid_on > (now() at time zone 'Asia/Kolkata')::date
    or (payment_method is not null and payment_method not in ('cash', 'upi', 'other'))
    or (previous_id is null and (amount = 0 or reason is not null))
    or (previous_id is not null and (reason is null or length(reason) > 500)) then
    raise exception 'Invalid payment details' using errcode = '22023';
  end if;

  -- Serialize receipt changes with order saves and other receipt changes.
  perform 1 from public.orders where id = oid for update;
  if not found then raise exception 'Order not found' using errcode = '22023'; end if;

  select * into existing from public.payments where id = payment_id;
  if found then
    if existing.order_id = oid and existing.amount_paise = amount
      and existing.method is not distinct from payment_method
      and existing.payment_date = paid_on
      and existing.supersedes_id is not distinct from previous_id
      and existing.correction_reason is not distinct from reason then
      return payment_id;
    end if;
    raise exception 'Payment request already used' using errcode = '23505';
  end if;

  if previous_id is not null then
    if not exists (select 1 from public.payments where id = previous_id and order_id = oid) then
      raise exception 'Payment does not belong to this order' using errcode = '22023';
    end if;
    if exists (select 1 from public.payments where supersedes_id = previous_id) then
      raise exception 'Payment changed elsewhere' using errcode = '40001';
    end if;
  end if;

  insert into public.payments(id, order_id, amount_paise, method, payment_date,
    supersedes_id, correction_reason, recorded_by)
  values (payment_id, oid, amount, payment_method, paid_on, previous_id, reason, auth.uid());
  return payment_id;
end $$;
revoke all on function public.record_payment(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.record_payment(jsonb) to authenticated;

create function public.set_cash_on_delivery(oid uuid, expected boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_owner() then
    raise exception 'Owner access required' using errcode = '42501';
  end if;
  if expected is null then raise exception 'Invalid payment expectation' using errcode = '22023'; end if;
  update public.orders set cash_on_delivery = expected
  where id = oid and (not expected or fulfillment = 'delivery');
  if not found then raise exception 'A delivery order is required' using errcode = '22023'; end if;
end $$;
revoke all on function public.set_cash_on_delivery(uuid, boolean) from public, anon, authenticated, service_role;
grant execute on function public.set_cash_on_delivery(uuid, boolean) to authenticated;

-- A security-invoker view preserves the caller's RLS and table grants. Use the
-- same finalized order total as orderTotal(): every cake must have a price.
create view public.order_payment_summary with (security_invoker = true) as
with cake_totals as (
  select order_id, case when count(*) = count(price_paise) then sum(price_paise)::bigint end as subtotal
  from public.cake_items group by order_id
), receipts as (
  select p.order_id, sum(p.amount_paise)::bigint as paid_paise
  from public.payments p
  where not exists (select 1 from public.payments correction where correction.supersedes_id = p.id)
  group by p.order_id
), totals as (
  select o.id as order_id, o.customer_id, c.name as customer_name, o.due_date,
    o.status as order_status, o.fulfillment, o.cash_on_delivery,
    ct.subtotal + o.delivery_fee_paise as total_paise,
    coalesce(r.paid_paise, 0) as paid_paise
  from public.orders o
  left join public.customers c on c.id = o.customer_id
  left join cake_totals ct on ct.order_id = o.id
  left join receipts r on r.order_id = o.id
), balances as (
  select *,
    case when total_paise is not null then greatest(total_paise - paid_paise, 0) end as balance_paise,
    case when total_paise is not null then greatest(paid_paise - total_paise, 0) end as credit_paise
  from totals
)
select *,
  case when total_paise is null then 'price_pending'
    when paid_paise > total_paise then 'overpaid'
    when paid_paise = total_paise then 'paid'
    when paid_paise = 0 then 'unpaid'
    else 'partially_paid' end as payment_status,
  case when order_status in ('draft', 'inquiry', 'cancelled') then 'excluded'
    when total_paise is null then 'price_pending'
    when balance_paise = 0 then 'settled'
    when order_status = 'completed' and fulfillment = 'delivery' then 'unpaid_delivered'
    when order_status = 'completed' then 'unpaid_picked_up'
    when cash_on_delivery and fulfillment = 'delivery' then 'expected_cod'
    else 'outstanding' end as collection_status,
  case when total_paise is null then null
    when order_status in ('draft', 'inquiry', 'cancelled') then 0
    else balance_paise end as outstanding_paise
from balances;
revoke all on public.order_payment_summary from public, anon, authenticated, service_role;
grant select on public.order_payment_summary to authenticated;

commit;
