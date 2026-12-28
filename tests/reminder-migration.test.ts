import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const owner = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";

const platform = `
create role anon;
create role authenticated;
create role service_role bypassrls;
alter default privileges in schema public grant truncate, references, trigger, maintain on tables to anon, authenticated, service_role;
alter default privileges grant execute on functions to anon, authenticated, service_role;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth to authenticated, anon;
create schema storage;
create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
grant usage on schema storage to authenticated, anon;
grant select, insert, delete on storage.objects to authenticated, anon;
`;

let db: PGlite;

async function asServiceRole() {
  await db.exec("reset role; set role service_role");
}

async function asRole(role: "anon" | "authenticated", userId?: string) {
  await db.exec(`reset role; set role ${role}`);
  if (userId) {
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [
      userId,
    ]);
  }
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(platform);
  await db.query("insert into auth.users values ($1), ($2)", [owner, other]);
  await db.exec(
    readFileSync("supabase/migrations/202612200001_core.sql", "utf8"),
  );
  await db.exec(
    readFileSync("supabase/migrations/202612220001_payments.sql", "utf8"),
  );
  await db.exec(
    readFileSync("supabase/migrations/202612220002_payment_integrity.sql", "utf8"),
  );
  await db.exec(
    readFileSync("supabase/migrations/202612220003_tasks.sql", "utf8"),
  );
  await db.exec(
    readFileSync(
      "supabase/migrations/202612250001_optional_customer_phone.sql",
      "utf8",
    ),
  );
  await db.exec(
    readFileSync("supabase/migrations/202612260001_order_lifecycle.sql", "utf8"),
  );
  await db.exec(
    readFileSync("supabase/migrations/202612270001_reminder_worker.sql", "utf8"),
  );
  await db.query("insert into public.owner_account(user_id) values ($1)", [
    owner,
  ]);
});

beforeEach(async () => {
  await db.exec(
    "reset role; truncate public.tasks, public.reminders, public.orders, public.customers, public.push_subscriptions restart identity cascade;",
  );
  await asServiceRole();
});

afterAll(async () => {
  await db?.close();
});

describe("reminder worker migration and RPCs", () => {
  it("enforces least-privilege execute grants for worker RPCs", async () => {
    await asRole("anon");
    await expect(
      db.query("select public.ensure_daily_digest(now())"),
    ).rejects.toThrow(/permission denied/);
    await expect(
      db.query("select * from public.claim_due_reminders(now(), 10, 120)"),
    ).rejects.toThrow(/permission denied/);
    await expect(
      db.query("select * from public.get_daily_digest_counts(now())"),
    ).rejects.toThrow(/permission denied/);
    await expect(
      db.query("select * from public.get_owner_push_subscriptions()"),
    ).rejects.toThrow(/permission denied/);

    await asRole("authenticated", owner);
    await expect(
      db.query("select public.ensure_daily_digest(now())"),
    ).rejects.toThrow(/permission denied/);
    await expect(
      db.query(
        "select public.complete_reminder_claim(gen_random_uuid(), gen_random_uuid(), 'accepted')",
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(
      db.query(
        "select public.record_push_subscription_result('https://fcm.googleapis.com/x', true, false)",
      ),
    ).rejects.toThrow(/permission denied/);
  });

  it("creates the 6 PM IST daily digest idempotently once 18:00 IST arrives", async () => {
    // 2026-12-27 17:59 IST == 12:29 UTC
    const before = await db.query<{ id: string | null }>(
      "select public.ensure_daily_digest('2026-12-27T12:29:00Z'::timestamptz) as id",
    );
    expect(before.rows[0].id).toBeNull();

    // 2026-12-27 18:00 IST == 12:30 UTC
    const first = await db.query<{ id: string }>(
      "select public.ensure_daily_digest('2026-12-27T12:30:00Z'::timestamptz) as id",
    );
    const second = await db.query<{ id: string }>(
      "select public.ensure_daily_digest('2026-12-27T12:45:00Z'::timestamptz) as id",
    );
    expect(first.rows[0].id).toBeTruthy();
    expect(second.rows[0].id).toBe(first.rows[0].id);

    await db.exec("reset role");
    const rows = await db.query<{
      kind: string;
      order_id: string | null;
      idempotency_key: string;
      expires_at: string | Date;
    }>(
      "select kind, order_id, idempotency_key, expires_at from public.reminders",
    );
    expect(rows.rows).toHaveLength(1);
    expect(rows.rows[0]).toMatchObject({
      kind: "daily_digest",
      order_id: null,
      idempotency_key: "daily_digest:2026-12-27",
    });
    // Next IST midnight (2026-12-28 00:00 IST == 2026-12-27T18:30:00Z).
    expect(new Date(rows.rows[0].expires_at).toISOString()).toBe(
      "2026-12-27T18:30:00.000Z",
    );
  });

  it("claims urgent and daily_digest, skips preceding_evening, expires obsolete, and invalidates rescheduled", async () => {
    await db.exec("reset role");
    const customerId = crypto.randomUUID();
    const activeOrder = crypto.randomUUID();
    const cancelledOrder = crypto.randomUUID();
    const pastOrder = crypto.randomUUID();
    const rescheduledOrder = crypto.randomUUID();

    await db.query(
      "insert into public.customers(id, name, phone) values ($1, 'Riya', null)",
      [customerId],
    );
    await db.query(
      `insert into public.orders(id, customer_id, source, status, due_date, fulfillment, schedule_revision)
       values
         ($1, $5, 'phone', 'confirmed', '2026-12-27', 'pickup', 1),
         ($2, $5, 'phone', 'cancelled', '2026-12-27', 'pickup', 1),
         ($3, $5, 'phone', 'confirmed', '2026-12-26', 'pickup', 1),
         ($4, $5, 'phone', 'confirmed', '2026-12-28', 'pickup', 2)`,
      [activeOrder, cancelledOrder, pastOrder, rescheduledOrder, customerId],
    );

    await db.query(
      `insert into public.reminders(order_id, schedule_revision, kind, scheduled_at, state, idempotency_key)
       values
         ($1, 1, 'urgent', '2026-12-27T12:00:00Z', 'pending', 'u-active'),
         ($1, 1, 'preceding_evening', '2026-12-26T12:30:00Z', 'pending', 'pe-active'),
         ($2, 1, 'urgent', '2026-12-27T12:00:00Z', 'pending', 'u-cancelled'),
         ($3, 1, 'urgent', '2026-12-26T12:00:00Z', 'pending', 'u-past'),
         ($4, 1, 'urgent', '2026-12-27T12:00:00Z', 'pending', 'u-stale-rev')`,
      [activeOrder, cancelledOrder, pastOrder, rescheduledOrder],
    );

    await asServiceRole();
    const claimed = await db.query<{
      kind: string;
      order_id: string | null;
      claim_token: string;
    }>(
      "select kind, order_id, claim_token from public.claim_due_reminders('2026-12-27T12:30:00Z'::timestamptz, 10, 120)",
    );
    expect(claimed.rows).toHaveLength(1);
    expect(claimed.rows[0].order_id).toBe(activeOrder);
    expect(claimed.rows[0].kind).toBe("urgent");
    expect(claimed.rows[0].claim_token).toBeTruthy();

    await db.exec("reset role");
    const states = await db.query<{ idempotency_key: string; state: string }>(
      "select idempotency_key, state from public.reminders order by idempotency_key",
    );
    expect(states.rows).toEqual([
      { idempotency_key: "pe-active", state: "pending" },
      { idempotency_key: "u-active", state: "claimed" },
      { idempotency_key: "u-cancelled", state: "invalidated" },
      { idempotency_key: "u-past", state: "expired" },
      { idempotency_key: "u-stale-rev", state: "invalidated" },
    ]);
  });

  it("supports stale-claim recovery, rejects stale claim tokens, defers without consuming retries, and fails after 3 attempts", async () => {
    const t0 = "2026-12-27T12:30:00Z";
    await db.query("select public.ensure_daily_digest($1::timestamptz)", [t0]);

    const c1 = await db.query<{ id: string; claim_token: string }>(
      "select id, claim_token from public.claim_due_reminders($1::timestamptz, 10, 120)",
      [t0],
    );
    const { id, claim_token: oldToken } = c1.rows[0];

    // Reclaim after stale window (121s later)
    const t1 = "2026-12-27T12:32:01Z";
    const c2 = await db.query<{ id: string; claim_token: string }>(
      "select id, claim_token from public.claim_due_reminders($1::timestamptz, 10, 120)",
      [t1],
    );
    expect(c2.rows).toHaveLength(1);
    const newToken = c2.rows[0].claim_token;
    expect(newToken).not.toBe(oldToken);

    // Old token is ignored
    const ignored = await db.query<{ out: string }>(
      "select public.complete_reminder_claim($1, $2, 'accepted', $3::timestamptz, 300, 3, null) as out",
      [id, oldToken, t1],
    );
    expect(ignored.rows[0].out).toBe("ignored");

    // no_devices does NOT consume retry attempts
    const deferred = await db.query<{ out: string }>(
      "select public.complete_reminder_claim($1, $2, 'no_devices', $3::timestamptz, 300, 3, 'none') as out",
      [id, newToken, t1],
    );
    expect(deferred.rows[0].out).toBe("deferred");
    await db.exec("reset role");
    const afterDefer = await db.query<{ attempts: number; state: string }>(
      "select attempts, state from public.reminders where id = $1",
      [id],
    );
    expect(afterDefer.rows[0]).toEqual({ attempts: 0, state: "pending" });
    await asServiceRole();

    // 3 bounded retry attempts -> failed
    let cursor = new Date("2026-12-27T12:38:00Z");
    const expectedOutcomes = ["retry_scheduled", "retry_scheduled", "failed"];
    for (let i = 0; i < 3; i += 1) {
      const claim = await db.query<{ claim_token: string }>(
        "select claim_token from public.claim_due_reminders($1::timestamptz, 10, 120)",
        [cursor.toISOString()],
      );
      expect(claim.rows).toHaveLength(1);
      const outcome = await db.query<{ out: string }>(
        "select public.complete_reminder_claim($1, $2, 'retry', $3::timestamptz, 300, 3, 'HTTP 503') as out",
        [id, claim.rows[0].claim_token, cursor.toISOString()],
      );
      expect(outcome.rows[0].out).toBe(expectedOutcomes[i]);
      cursor = new Date(cursor.getTime() + 301_000);
    }

    await db.exec("reset role");
    const finalState = await db.query<{ attempts: number; state: string }>(
      "select attempts, state from public.reminders where id = $1",
      [id],
    );
    expect(finalState.rows[0]).toEqual({ attempts: 3, state: "failed" });
  });

  it("matches Today task relevance and active order counts without returning PII", async () => {
    await db.exec("reset role");
    const customerId = crypto.randomUUID();
    await db.query(
      "insert into public.customers(id, name, phone) values ($1, 'Secret Name', '9999999999')",
      [customerId],
    );
    await db.query(
      `insert into public.orders(id, customer_id, source, status, due_date, fulfillment)
       values
         (gen_random_uuid(), $1, 'phone', 'confirmed', '2026-12-26', 'pickup'),
         (gen_random_uuid(), $1, 'phone', 'confirmed', '2026-12-27', 'pickup'),
         (gen_random_uuid(), $1, 'phone', 'confirmed', '2026-12-28', 'pickup'),
         (gen_random_uuid(), $1, 'phone', 'completed', '2026-12-28', 'pickup')`,
      [customerId],
    );
    await db.query(
      `insert into public.tasks(title, due_date, is_important, completed_at)
       values
         ('Important undated', null, true, null),
         ('Due in 3 days', '2026-12-30', false, null),
         ('Due in 4 days', '2026-12-31', false, null),
         ('Already done', '2026-12-27', true, now())`,
    );

    await asServiceRole();
    const counts = await db.query<{
      orders_due_tomorrow: number;
      orders_due_today_or_overdue: number;
      relevant_tasks: number;
    }>(
      "select * from public.get_daily_digest_counts('2026-12-27T12:30:00Z'::timestamptz)",
    );
    expect(counts.rows[0]).toMatchObject({
      orders_due_tomorrow: 1,
      orders_due_today_or_overdue: 2,
      relevant_tasks: 2,
    });
  });

  it("returns only the singleton owner's active subscriptions and records send outcomes", async () => {
    await db.exec("reset role");
    const ownerEndpoint = "https://fcm.googleapis.com/fcm/send/owner-device";
    const otherEndpoint = "https://fcm.googleapis.com/fcm/send/other-device";
    await db.query(
      `insert into public.push_subscriptions(endpoint, user_id, p256dh, auth_secret, active)
       values
         ($1, $3, 'p1', 'a1', true),
         ($2, $4, 'p2', 'a2', true)`,
      [ownerEndpoint, otherEndpoint, owner, other],
    );

    await asServiceRole();
    const subs = await db.query<{ endpoint: string }>(
      "select endpoint from public.get_owner_push_subscriptions()",
    );
    expect(subs.rows).toEqual([{ endpoint: ownerEndpoint }]);

    await db.query(
      "select public.record_push_subscription_result($1, false, true, '2026-12-27T12:30:00Z'::timestamptz, 'HTTP 410')",
      [ownerEndpoint],
    );
    const afterExpire = await db.query<{ endpoint: string }>(
      "select endpoint from public.get_owner_push_subscriptions()",
    );
    expect(afterExpire.rows).toEqual([]);

    // Subsequent transient failure or ok result must NEVER reactivate a disabled subscription.
    await db.query(
      "select public.record_push_subscription_result($1, false, false, '2026-12-27T12:35:00Z'::timestamptz, 'HTTP 503')",
      [ownerEndpoint],
    );
    await db.query(
      "select public.record_push_subscription_result($1, true, false, '2026-12-27T12:40:00Z'::timestamptz, null)",
      [ownerEndpoint],
    );
    const stillDisabled = await db.query<{ endpoint: string }>(
      "select endpoint from public.get_owner_push_subscriptions()",
    );
    expect(stillDisabled.rows).toEqual([]);
  });
});
