-- Minimal additive migration for the simplified MVP reminder worker.
-- Reuses public.reminders and public.push_subscriptions without adding
-- per-device delivery ledgers, digest revision tables, or a heartbeat table.
begin;

-- Allow daily_digest rows (no single order_id) while keeping order_id required
-- for all per-order reminder kinds.
alter table public.reminders
  alter column order_id drop not null;

alter table public.reminders
  drop constraint if exists reminders_kind_check;

alter table public.reminders
  add constraint reminders_kind_check
  check (kind in ('preceding_evening', 'urgent', 'inquiry', 'day_of', 'pickup', 'daily_digest'));

alter table public.reminders
  drop constraint if exists reminders_order_kind_check;

alter table public.reminders
  add constraint reminders_order_kind_check
  check (
    (kind = 'daily_digest' and order_id is null)
    or (kind <> 'daily_digest' and order_id is not null)
  );

-- Explicit expired state distinguishes obsolete reminders from delivery failures.
alter table public.reminders
  drop constraint if exists reminders_state_check;

alter table public.reminders
  add constraint reminders_state_check
  check (state in ('pending', 'claimed', 'accepted', 'failed', 'invalidated', 'expired'));

-- Simple claim token for stale-claim safety and optional explicit expiration.
alter table public.reminders
  add column if not exists claim_token uuid,
  add column if not exists expires_at timestamptz;

-- Ensure today's 18:00 IST daily digest exists once the 6 PM IST window opens.
-- Idempotent via idempotency_key = 'daily_digest:YYYY-MM-DD'.
create or replace function public.ensure_daily_digest(
  p_now timestamptz default now()
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_today date := (p_now at time zone 'Asia/Kolkata')::date;
  v_scheduled_at timestamptz := (v_today + time '18:00') at time zone 'Asia/Kolkata';
  v_expires_at timestamptz := ((v_today + 1) + time '00:00') at time zone 'Asia/Kolkata';
  v_key text := 'daily_digest:' || v_today::text;
  v_id uuid;
begin
  if p_now < v_scheduled_at then
    return null;
  end if;

  insert into public.reminders (
    order_id,
    schedule_revision,
    kind,
    scheduled_at,
    expires_at,
    state,
    channel,
    idempotency_key
  )
  values (
    null,
    0,
    'daily_digest',
    v_scheduled_at,
    v_expires_at,
    'pending',
    'web_push',
    v_key
  )
  on conflict (idempotency_key) do nothing
  returning id into v_id;

  if v_id is null then
    select r.id into v_id
    from public.reminders r
    where r.idempotency_key = v_key;
  end if;

  return v_id;
end;
$$;

revoke all on function public.ensure_daily_digest(timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.ensure_daily_digest(timestamptz)
  to service_role;

-- Expire/invalidate obsolete reminders, recover stale claims, and atomically
-- claim a small batch of eligible urgent and daily_digest reminders.
-- Re-checks order status and schedule_revision on every claim including retries.
-- Does NOT increment attempts here so unavailable devices never consume retries.
create or replace function public.claim_due_reminders(
  p_now timestamptz default now(),
  p_batch_size integer default 10,
  p_stale_claim_seconds integer default 120
) returns table (
  id uuid,
  kind text,
  order_id uuid,
  schedule_revision integer,
  scheduled_at timestamptz,
  attempts integer,
  claim_token uuid,
  expires_at timestamptz
)
language plpgsql security definer set search_path = '' as $$
declare
  v_today date := (p_now at time zone 'Asia/Kolkata')::date;
  v_limit integer := least(greatest(coalesce(p_batch_size, 10), 1), 50);
  v_stale_secs integer := greatest(coalesce(p_stale_claim_seconds, 120), 30);
begin
  -- 1. Expire reminders past their explicit expiration time.
  update public.reminders r
  set state = 'expired',
      claim_token = null,
      claimed_at = null,
      next_attempt_at = null,
      last_error = coalesce(r.last_error, 'expired')
  where r.expires_at is not null
    and r.expires_at <= p_now
    and (
      r.state = 'pending'
      or (r.state = 'claimed' and r.claimed_at <= p_now - make_interval(secs => v_stale_secs))
    );

  -- 2. Invalidate order reminders whose order is closed or rescheduled.
  update public.reminders r
  set state = 'invalidated',
      claim_token = null,
      claimed_at = null,
      next_attempt_at = null,
      last_error = 'order_ineligible_or_rescheduled'
  from public.orders o
  where r.order_id = o.id
    and (
      r.state = 'pending'
      or (r.state = 'claimed' and r.claimed_at <= p_now - make_interval(secs => v_stale_secs))
    )
    and (
      o.status not in ('confirmed', 'preparing', 'ready')
      or o.schedule_revision <> r.schedule_revision
    );

  -- 3. Expire order reminders whose due date has already passed in IST.
  update public.reminders r
  set state = 'expired',
      claim_token = null,
      claimed_at = null,
      next_attempt_at = null,
      last_error = 'order_due_date_passed'
  from public.orders o
  where r.order_id = o.id
    and r.kind in ('urgent', 'preceding_evening')
    and (
      r.state = 'pending'
      or (r.state = 'claimed' and r.claimed_at <= p_now - make_interval(secs => v_stale_secs))
    )
    and o.due_date < v_today;

  -- 4. Claim a small batch of eligible urgent and daily_digest reminders.
  return query
  with candidates as (
    select r.id
    from public.reminders r
    left join public.orders o on o.id = r.order_id
    where r.channel = 'web_push'
      and r.kind in ('urgent', 'daily_digest')
      and r.attempts < 3
      and (r.expires_at is null or r.expires_at > p_now)
      and (
        (
          r.state = 'pending'
          and r.scheduled_at <= p_now
          and (r.next_attempt_at is null or r.next_attempt_at <= p_now)
        )
        or (
          r.state = 'claimed'
          and r.claimed_at <= p_now - make_interval(secs => v_stale_secs)
        )
      )
      and (
        r.kind = 'daily_digest'
        or (
          o.id is not null
          and o.status in ('confirmed', 'preparing', 'ready')
          and o.schedule_revision = r.schedule_revision
          and o.due_date >= v_today
        )
      )
    order by case when r.kind = 'urgent' then 0 else 1 end, r.scheduled_at asc
    limit v_limit
    for update of r skip locked
  )
  update public.reminders r
  set state = 'claimed',
      claimed_at = p_now,
      claim_token = gen_random_uuid()
  from candidates c
  where r.id = c.id
  returning
    r.id,
    r.kind,
    r.order_id,
    r.schedule_revision,
    r.scheduled_at,
    r.attempts,
    r.claim_token,
    r.expires_at;
end;
$$;

revoke all on function public.claim_due_reminders(timestamptz, integer, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.claim_due_reminders(timestamptz, integer, integer)
  to service_role;

-- Finalize a claimed reminder only if the claim_token still matches.
-- 'no_devices' defers the reminder without consuming retry attempts.
-- 'retry' consumes one attempt with a fixed retry interval and marks 'failed'
-- once p_max_attempts (default 3) is reached.
create or replace function public.complete_reminder_claim(
  p_id uuid,
  p_claim_token uuid,
  p_outcome text,
  p_now timestamptz default now(),
  p_retry_delay_seconds integer default 300,
  p_max_attempts integer default 3,
  p_error text default null
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.reminders%rowtype;
  v_delay integer := greatest(coalesce(p_retry_delay_seconds, 300), 60);
  v_max integer := greatest(coalesce(p_max_attempts, 3), 1);
  v_next_attempts integer;
begin
  if p_outcome is null or p_outcome not in ('accepted', 'no_devices', 'retry', 'expired', 'invalidated') then
    raise exception 'Invalid reminder outcome' using errcode = '22023';
  end if;

  select * into v_row
  from public.reminders
  where id = p_id
    and state = 'claimed'
    and claim_token = p_claim_token
  for update;

  if not found then
    return 'ignored';
  end if;

  if p_outcome = 'accepted' then
    update public.reminders
    set state = 'accepted',
        accepted_at = p_now,
        attempts = v_row.attempts + 1,
        next_attempt_at = null,
        claimed_at = null,
        claim_token = null,
        last_error = null
    where id = p_id;
    return 'accepted';
  end if;

  if p_outcome = 'no_devices' then
    update public.reminders
    set state = 'pending',
        next_attempt_at = p_now + make_interval(secs => v_delay),
        claimed_at = null,
        claim_token = null,
        last_error = left(coalesce(p_error, 'No active push subscriptions'), 500)
    where id = p_id;
    return 'deferred';
  end if;

  if p_outcome = 'expired' then
    update public.reminders
    set state = 'expired',
        next_attempt_at = null,
        claimed_at = null,
        claim_token = null,
        last_error = left(coalesce(p_error, 'expired'), 500)
    where id = p_id;
    return 'expired';
  end if;

  if p_outcome = 'invalidated' then
    update public.reminders
    set state = 'invalidated',
        next_attempt_at = null,
        claimed_at = null,
        claim_token = null,
        last_error = left(coalesce(p_error, 'invalidated'), 500)
    where id = p_id;
    return 'invalidated';
  end if;

  v_next_attempts := v_row.attempts + 1;
  if v_next_attempts >= v_max then
    update public.reminders
    set state = 'failed',
        attempts = v_next_attempts,
        next_attempt_at = null,
        claimed_at = null,
        claim_token = null,
        last_error = left(coalesce(p_error, 'delivery_failed'), 500)
    where id = p_id;
    return 'failed';
  end if;

  update public.reminders
  set state = 'pending',
      attempts = v_next_attempts,
      next_attempt_at = p_now + make_interval(secs => v_delay),
      claimed_at = null,
      claim_token = null,
      last_error = left(coalesce(p_error, 'delivery_failed'), 500)
  where id = p_id;
  return 'retry_scheduled';
end;
$$;

revoke all on function public.complete_reminder_claim(uuid, uuid, text, timestamptz, integer, integer, text)
  from public, anon, authenticated, service_role;
grant execute on function public.complete_reminder_claim(uuid, uuid, text, timestamptz, integer, integer, text)
  to service_role;

-- Privacy-safe counts for the 6 PM IST daily digest (no customer PII or titles).
-- Task relevance matches src/lib/tasks.ts selectTodayTasks (today + 3 days in IST).
create or replace function public.get_daily_digest_counts(
  p_now timestamptz default now()
) returns table (
  today_date date,
  tomorrow_date date,
  orders_due_tomorrow integer,
  orders_due_today_or_overdue integer,
  relevant_tasks integer
)
language sql stable security definer set search_path = '' as $$
  with dates as (
    select
      (p_now at time zone 'Asia/Kolkata')::date as today,
      (p_now at time zone 'Asia/Kolkata')::date + 1 as tomorrow,
      (p_now at time zone 'Asia/Kolkata')::date + 3 as task_limit
  )
  select
    d.today,
    d.tomorrow,
    (
      select count(*)::integer
      from public.orders o
      where o.status in ('confirmed', 'preparing', 'ready')
        and o.due_date = d.tomorrow
    ),
    (
      select count(*)::integer
      from public.orders o
      where o.status in ('confirmed', 'preparing', 'ready')
        and o.due_date <= d.today
    ),
    (
      select count(*)::integer
      from public.tasks t
      where t.completed_at is null
        and (
          t.is_important
          or (t.due_date is not null and t.due_date <= d.task_limit)
        )
    )
  from dates d;
$$;

revoke all on function public.get_daily_digest_counts(timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.get_daily_digest_counts(timestamptz)
  to service_role;

-- Return only active subscriptions belonging to the singleton owner account.
create or replace function public.get_owner_push_subscriptions()
returns table (
  endpoint text,
  p256dh text,
  auth_secret text
)
language sql stable security definer set search_path = '' as $$
  select s.endpoint, s.p256dh, s.auth_secret
  from public.push_subscriptions s
  inner join public.owner_account oa on oa.user_id = s.user_id
  where s.active = true;
$$;

revoke all on function public.get_owner_push_subscriptions()
  from public, anon, authenticated, service_role;
grant execute on function public.get_owner_push_subscriptions()
  to service_role;

-- Record provider outcome for a single owner push subscription.
create or replace function public.record_push_subscription_result(
  p_endpoint text,
  p_ok boolean,
  p_expired boolean,
  p_now timestamptz default now(),
  p_error text default null
) returns void
language sql security definer set search_path = '' as $$
  update public.push_subscriptions s
  set
    last_accepted_at = case when p_ok then p_now else s.last_accepted_at end,
    active = s.active and not (not p_ok and coalesce(p_expired, false)),
    last_error = case when p_ok then null else left(coalesce(p_error, 'Push send failed'), 500) end
  where s.endpoint = p_endpoint
    and exists (
      select 1 from public.owner_account oa where oa.user_id = s.user_id
    );
$$;

revoke all on function public.record_push_subscription_result(text, boolean, boolean, timestamptz, text)
  from public, anon, authenticated, service_role;
grant execute on function public.record_push_subscription_result(text, boolean, boolean, timestamptz, text)
  to service_role;

commit;
