# Reminder Worker (Simplified MVP)

Cakewalk serves one baker with primarily one Android device. This worker delivers the **6 PM IST daily digest** (active orders and Today-relevant tasks) and **per-order urgent reminders** using the existing `public.reminders`, `public.push_subscriptions`, and `web-push` infrastructure.

## Components

- **Additive migration:** [202612270001_reminder_worker.sql](../supabase/migrations/202612270001_reminder_worker.sql)
  - Allows `order_id IS NULL` for `daily_digest` while keeping `order_id` required for order-scoped kinds.
  - Adds the `expired` state and two columns: `claim_token uuid` and `expires_at timestamptz`.
  - Adds six `service_role`-only `security definer` RPCs (revoked from `public`, `anon`, and `authenticated`):
    - `ensure_daily_digest(p_now)`
    - `claim_due_reminders(p_now, p_batch_size, p_stale_claim_seconds)`
    - `complete_reminder_claim(p_id, p_claim_token, p_outcome, p_now, p_retry_delay_seconds, p_max_attempts, p_error)`
    - `get_daily_digest_counts(p_now)`
    - `get_owner_push_subscriptions()`
    - `record_push_subscription_result(p_endpoint, p_ok, p_expired, p_now, p_error)`
- **Core worker:** [src/lib/reminder-worker.ts](../src/lib/reminder-worker.ts)
  - Pure, dependency-injected module (`store`, `sendPush`, `now`, `getRemainingTimeMs`, `log`).
  - Defaults: batch size `10`, max attempts `3`, fixed retry delay `300s` (5 min), stale-claim recovery `120s`, push request timeout `10_000ms`, Lambda deadline safety margin `15_000ms` (10s request + 5s DB update/cleanup), TTL capped at `3600s` (urgent) / `21600s` (daily digest) and bounded by `expires_at` (next IST midnight for daily digests).
- **AWS Lambda adapter:** [src/lib/reminder-lambda.ts](../src/lib/reminder-lambda.ts)
  - Wires Supabase `service_role` RPC calls, `web-push`, `context.getRemainingTimeInMillis()`, and single-line JSON CloudWatch logs.

## Behavior & Invariants

- **Lock-screen privacy:** `urgent` payloads are generic ("An order needs attention soon. Open Cakewalk to review."). `daily_digest` payloads contain integer counts only (no customer names, phone numbers, addresses, inscriptions, prices, or task titles). Empty digests are expired without sending.
- **Today task relevance:** `get_daily_digest_counts` matches `selectTodayTasks` in [src/lib/tasks.ts](../src/lib/tasks.ts) (`completed_at is null` and either `is_important` or `due_date <= today + 3 days` in `Asia/Kolkata`).
- **Atomic claiming & stale-claim recovery:** `claim_due_reminders` uses `FOR UPDATE OF r SKIP LOCKED`, assigns a fresh `claim_token`, and reclaims rows stuck in `claimed` longer than `p_stale_claim_seconds`. `complete_reminder_claim` ignores updates whose `claim_token` no longer matches.
- **Eligibility & schedule revision checks:** On every claim (including retries), order reminders are checked against `orders.status in ('confirmed','preparing','ready')`, `orders.schedule_revision = reminders.schedule_revision`, and `orders.due_date >= today (IST)`. Ineligible or rescheduled rows are `invalidated`; past-due or past-`expires_at` rows are `expired`.
- **No retry consumption without devices:** When no active push subscriptions exist (or every subscription returns HTTP 404/410), the reminder is deferred with `outcome = 'no_devices'`, leaving `attempts` unchanged.
- **Bounded fixed-interval retries:** Transient send failures increment `attempts` and wait 5 minutes between attempts. On the 3rd failed attempt, the row transitions to `failed`.
- **Structured logs (no PII/secrets):** Logs are single-line JSON for CloudWatch Logs Insights containing reminder IDs, kinds, outcomes, attempt counts, and durations—never customer data, subscription endpoints, or encryption keys.

## Deferred Items & Trade-Offs

- **No per-device delivery ledger:** A reminder is marked `accepted` when at least one active device accepts it. For a single-owner, single-primary-device setup, per-device tracking adds schema and retry complexity with little practical value.
- **No digest revision tracking:** One `daily_digest` row per IST date (`daily_digest:YYYY-MM-DD`). Changes made after the 6 PM IST digest is accepted are visible inside the app on Today.
- **No heartbeat table:** Monitoring relies on structured CloudWatch logs and Lambda error/duration metrics instead of a database table updated on every tick.

## Accepted Limitations

1. **External-send race:** An order can be cancelled, completed, or rescheduled in Postgres *after* `claim_due_reminders` commits and *before/during* the outbound `web-push` HTTP request. `complete_reminder_claim` ignores stale tokens, so database state stays consistent, but an already-dispatched push cannot be recalled.
2. **Possible duplicate notifications after partial failures:** If `web-push` succeeds for a device and the Lambda times out, crashes, or fails before recording `accepted` (or succeeds on one of two devices before crashing), stale-claim recovery will reclaim and re-send the reminder.
3. **`preceding_evening` rows:** Existing `save_order` / `change_order_status` RPCs still insert `preceding_evening` rows for compatibility with existing flows. The worker does not send them separately because the 6 PM IST `daily_digest` consolidates them; past-due rows are expired automatically.

## Deployment Prerequisites (Not Executed)

1. Follow the README reconciliation procedure before applying `202612270001_reminder_worker.sql` to any remote Supabase project. Review `supabase db push --remote --dry-run` first.
2. Package `src/lib/reminder-lambda.ts` (and its local imports `reminder-worker.ts`, `push.ts`, plus runtime dependencies `@supabase/supabase-js`, `web-push`, `zod`) as a Node.js AWS Lambda function with handler `handler`.
3. Configure Lambda environment variables securely:
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY` (dedicated server-side secret; never expose to the browser)
   - `NEXT_PUBLIC_VAPID_PUBLIC_KEY`
   - `VAPID_PRIVATE_KEY`
   - `VAPID_SUBJECT`
4. Attach a minimal IAM execution role allowing CloudWatch Logs writes, and create an EventBridge schedule invoking the Lambda periodically (e.g. every 5 minutes).
5. Run end-to-end verification on the real Android device with synthetic data before relying on automated notifications.
