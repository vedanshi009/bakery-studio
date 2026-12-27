import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { beforeAll, afterAll, beforeEach, describe, it, expect } from "vitest";
import {
  newOrder,
  newCake,
  localDate,
  addDays,
  primaryReminder,
  orderTotal,
  type Order,
} from "../src/lib/domain";
import { summarizePayments, type PaymentInput, type PaymentSummary } from "../src/lib/payments";

const owner = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
let db: PGlite;
// Model Supabase's role, JWT and storage interfaces. The migration runs unchanged on PostgreSQL.
const platform = `create role anon; create role authenticated; create role service_role bypassrls;
-- Model the residual table privileges retained when automatic API grants are disabled.
alter default privileges in schema public grant truncate, references, trigger, maintain on tables to anon, authenticated, service_role;
-- Exercise explicit function revocation even under broader legacy function defaults.
alter default privileges grant execute on functions to anon, authenticated, service_role;
create schema auth; create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
grant usage on schema auth to authenticated,anon;
create schema storage; create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);
alter table storage.objects enable row level security;
grant usage on schema storage to authenticated,anon;
grant select, insert, delete on storage.objects to authenticated,anon;`;

async function actAs(id: string) {
  await db.exec("reset role; set role authenticated");
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
}
async function save(order: Order) {
  const result = await db.query<{ save_order: number }>(
    "select public.save_order($1::jsonb)",
    [JSON.stringify(order)],
  );
  return result.rows[0].save_order;
}
function payment(orderId: string, amount: number, patch: Partial<PaymentInput> = {}): PaymentInput {
  return {
    id: crypto.randomUUID(), order_id: orderId, amount_paise: amount,
    method: null, payment_date: localDate(), supersedes_id: null, correction_reason: null,
    expected_balance_paise: null,
    ...patch,
  };
}
async function record(receipt: PaymentInput) {
  const result = await db.query<{ record_payment: string }>(
    "select public.record_payment($1::jsonb)", [JSON.stringify(receipt)],
  );
  return result.rows[0].record_payment;
}
async function paymentSummary(orderId: string): Promise<PaymentSummary> {
  const { rows } = await db.query<PaymentSummary>(
    "select * from public.order_payment_summary where order_id=$1", [orderId],
  );
  const row = rows[0];
  // PGlite exposes PostgreSQL bigint values directly; PostgREST encodes them as JSON numbers.
  return {
    ...row,
    total_paise: row.total_paise === null ? null : Number(row.total_paise),
    paid_paise: Number(row.paid_paise),
    balance_paise: row.balance_paise === null ? null : Number(row.balance_paise),
    credit_paise: row.credit_paise === null ? null : Number(row.credit_paise),
    outstanding_paise: row.outstanding_paise === null ? null : Number(row.outstanding_paise),
  };
}
function sample(): Order {
  const order = newOrder();
  return {
    ...order,
    status: "confirmed",
    due_date: addDays(localDate(), 2),
    customer: {
      id: crypto.randomUUID(),
      name: "Sample Riya",
      phone: "0000000000",
    },
    fulfillment: "delivery",
    delivery_fee_paise: 10000,
    cakes: [
      {
        ...order.cakes[0],
        flavour: "Chocolate",
        weight_kg: 0.5,
        price_paise: 80000,
        base_price_paise: 50000,
        requirements: [
          {
            id: crypto.randomUUID(),
            label: "Pink flowers",
            type: "decoration",
            done: false,
            note: "",
          },
          {
            id: crypto.randomUUID(),
            label: "Vanilla decoration",
            type: "ingredient",
            done: true,
            note: "",
          },
        ],
      },
      { ...newCake(), flavour: "Vanilla", inscription: "Happy Birthday Riya" },
    ],
  };
}
beforeAll(async () => {
  db = new PGlite();
  await db.exec(platform);
  await db.query("insert into auth.users values ($1),($2)", [owner, other]);
  await db.exec(
    readFileSync("supabase/migrations/202612200001_core.sql", "utf8"),
  );
  // Apply the new migration to an already-populated baseline, as in hosted dev.
  await db.exec(readFileSync("supabase/seed.sql", "utf8"));
  await db.exec(readFileSync("supabase/migrations/202612220001_payments.sql", "utf8"));
  expect((await db.query("select id from public.orders")).rows).toHaveLength(4);
  expect(await paymentSummary("20000000-0000-4000-8000-000000000001")).toMatchObject({
    cash_on_delivery: false, total_paise: null, paid_paise: 0, payment_status: "price_pending",
  });
  await db.query("insert into public.owner_account(user_id) values ($1)", [
    owner,
  ]);
  // Upgrade an order with an existing correction chain and a legacy COD flag.
  const legacyOrder = "20000000-0000-4000-8000-000000000001";
  await actAs(owner);
  const legacyReceipt = payment(legacyOrder, 10000, { method: "cash" });
  await record(legacyReceipt);
  await record(payment(legacyOrder, 8000, { supersedes_id: legacyReceipt.id, correction_reason: "Legacy correction" }));
  await db.query("select public.set_cash_on_delivery($1, true)", [legacyOrder]);
  await db.exec("reset role");
  await db.query("update public.orders set fulfillment='pickup',delivery_fee_paise=0 where id=$1", [legacyOrder]);
  await db.exec(readFileSync("supabase/migrations/202612220002_payment_integrity.sql", "utf8"));
  await db.exec(readFileSync("supabase/migrations/202612250001_optional_customer_phone.sql", "utf8"));
  await db.exec(readFileSync("supabase/migrations/202612260001_order_lifecycle.sql", "utf8"));
  expect((await db.query("select status from public.orders where id=$1", ["20000000-0000-4000-8000-000000000002"])).rows[0]).toEqual({ status: "preparing" });
  expect(await paymentSummary(legacyOrder)).toMatchObject({ paid_paise: 8000, cash_on_delivery: false, total_paise: null });
  expect((await db.query("select id from public.payments where order_id=$1", [legacyOrder])).rows).toHaveLength(2);
  expect((await db.query("select revision from public.orders where id=$1", [legacyOrder])).rows[0]).toEqual({ revision: 1 });
  await actAs(owner);
  expect(await record(legacyReceipt)).toBe(legacyReceipt.id);
  await db.exec("reset role");
});
beforeEach(async () => {
  await db.exec(
    "reset role; truncate public.payments,public.reminders,public.checklist_items,public.cake_references,public.cake_items,public.orders,public.customers,public.rate_card,public.push_subscriptions,storage.objects restart identity cascade;",
  );
  await actAs(owner);
});
afterAll(async () => {
  await db?.close();
});

describe("manual payment ledger and collection summaries", () => {
  it("keeps receipt amounts, expected COD and delivered debt independent of fulfillment", async () => {
    const order = sample();
    order.cakes[1].price_paise = 20000;
    order.revision = await save(order);
    const total = orderTotal(order)!;
    expect(await paymentSummary(order.id)).toMatchObject({
      total_paise: total, paid_paise: 0, outstanding_paise: total,
      payment_status: "unpaid", collection_status: "outstanding",
    });
    await db.query("select public.set_cash_on_delivery($1, true, 0)", [order.id]);
    const first = payment(order.id, 30000, { method: "cash" });
    expect(await record(first)).toBe(first.id);
    expect(await record(first)).toBe(first.id);
    expect(await paymentSummary(order.id)).toMatchObject({
      paid_paise: 30000, balance_paise: total - 30000,
      payment_status: "partially_paid", collection_status: "expected_cod",
    });
    expect((await db.query("select revision,status from public.orders where id=$1", [order.id])).rows[0]).toEqual({ revision: 1, status: "confirmed" });
    expect((await db.query("select state from public.reminders where order_id=$1", [order.id])).rows).toEqual([{ state: "pending" }]);

    order.cakes.forEach((cake) => { cake.prepared = true; });
    order.status = "completed";
    order.request_id = crypto.randomUUID();
    order.revision = await save(order);
    expect(await paymentSummary(order.id)).toMatchObject({
      cash_on_delivery: true, paid_paise: 30000,
      payment_status: "partially_paid", collection_status: "unpaid_delivered",
    });
    await record(payment(order.id, total - 30000, { method: "upi" }));
    expect(await paymentSummary(order.id)).toMatchObject({
      paid_paise: total, balance_paise: 0, outstanding_paise: 0,
      order_status: "completed", payment_status: "paid", collection_status: "settled",
    });
    expect((await db.query("select revision,status from public.orders where id=$1", [order.id])).rows[0]).toEqual({ revision: 2, status: "completed" });
    expect((await db.query("select state from public.reminders where order_id=$1", [order.id])).rows).toEqual([{ state: "invalidated" }]);
  });

  it("retains receipts on pending prices, derives credit after repricing and avoids counting excluded orders", async () => {
    const order = sample();
    order.revision = await save(order);
    await record(payment(order.id, 150000));
    const pending = await paymentSummary(order.id);
    expect(pending).toMatchObject({ total_paise: null, paid_paise: 150000, balance_paise: null,
      credit_paise: null, outstanding_paise: null, payment_status: "price_pending", collection_status: "price_pending" });
    expect(summarizePayments([pending])).toMatchObject({ receivedPaise: 150000, outstandingPaise: 0, pendingPriceOrders: 1 });
    order.cakes[1].price_paise = 60000;
    order.request_id = crypto.randomUUID();
    order.revision = await save(order);
    expect(await paymentSummary(order.id)).toMatchObject({ total_paise: 150000, payment_status: "paid" });
    order.cakes[1].price_paise = 50000;
    order.request_id = crypto.randomUUID();
    order.revision = await save(order);
    expect(await paymentSummary(order.id)).toMatchObject({ paid_paise: 150000, credit_paise: 10000, outstanding_paise: 0, payment_status: "overpaid" });
    order.status = "cancelled";
    order.request_id = crypto.randomUUID();
    await save(order);
    expect(await paymentSummary(order.id)).toMatchObject({ paid_paise: 150000, outstanding_paise: 0, collection_status: "excluded" });

    const draft = { ...sample(), status: "draft" as const };
    draft.cakes[1].price_paise = 20000;
    await save(draft);
    const draftSummary = await paymentSummary(draft.id);
    expect(draftSummary).toMatchObject({ balance_paise: 110000, outstanding_paise: 0, collection_status: "excluded" });
    expect(summarizePayments([draftSummary, await paymentSummary(order.id)])).toMatchObject({ receivedPaise: 150000, creditPaise: 10000, outstandingPaise: 0 });
  });

  it("versions corrections and voids without overwriting receipts or accepting stale or cross-order changes", async () => {
    const order = sample();
    order.cakes[1].price_paise = 20000;
    await save(order);
    const original = payment(order.id, 40000, { method: "cash" });
    await record(original);
    const corrected = payment(order.id, 25000, {
      method: "other", payment_date: addDays(localDate(), -1), supersedes_id: original.id, correction_reason: "Wrong amount and method",
    });
    expect(await record(corrected)).toBe(corrected.id);
    expect(await record(corrected)).toBe(corrected.id);
    expect(await paymentSummary(order.id)).toMatchObject({ paid_paise: 25000, payment_status: "partially_paid" });
    await expect(record({ ...corrected, amount_paise: 26000 })).rejects.toThrow("Payment request already used");
    await expect(record(payment(order.id, 20000, { supersedes_id: original.id, correction_reason: "Stale" }))).rejects.toThrow("Payment changed elsewhere");
    const second = sample();
    await save(second);
    await expect(record(payment(second.id, 1000, { supersedes_id: corrected.id, correction_reason: "Wrong order" }))).rejects.toThrow("Payment does not belong");
    const voided = payment(order.id, 0, { supersedes_id: corrected.id, correction_reason: "Receipt entered in error" });
    await record(voided);
    expect(await paymentSummary(order.id)).toMatchObject({ paid_paise: 0, payment_status: "unpaid" });
    const { rows } = await db.query<{ id: string; amount_paise: number; method: string | null; supersedes_id: string | null; recorded_by: string }>(
      "select id,amount_paise,method,supersedes_id,recorded_by from public.payments where order_id=$1", [order.id],
    );
    expect(rows).toHaveLength(3);
    expect(rows.find((row) => row.id === original.id)).toMatchObject({ method: "cash", supersedes_id: null, recorded_by: owner });
    expect(Number(rows.find((row) => row.id === original.id)!.amount_paise)).toBe(40000);
    expect(rows.find((row) => row.id === corrected.id)).toMatchObject({ method: "other", supersedes_id: original.id });
    expect(rows.find((row) => row.id === voided.id)).toMatchObject({ supersedes_id: corrected.id });
    // An erroneous void can itself be corrected, with the entire chain preserved.
    await record(payment(order.id, 5000, { supersedes_id: voided.id, correction_reason: "Restore actual receipt" }));
    expect(await paymentSummary(order.id)).toMatchObject({ paid_paise: 5000 });
  });

  it("rejects invalid receipts and prevents direct or unauthorized access", async () => {
    const order = sample();
    await save(order);
    for (const invalid of [
      payment(order.id, 0), payment(order.id, -1), payment(order.id, 3100000001),
      payment(order.id, 500, { payment_date: addDays(localDate(), 1) }),
      payment(order.id, 500, { payment_date: "-infinity" }),
      payment(order.id, 500, { payment_date: "2026-12-01 00:00:00" }),
      payment(order.id, 500, { method: "invalid" as PaymentInput["method"] }),
      payment(order.id, 500, { supersedes_id: crypto.randomUUID(), correction_reason: "" }),
    ]) await expect(record(invalid)).rejects.toThrow();
    await expect(record(payment(crypto.randomUUID(), 500))).rejects.toThrow("Order not found");
    await record(payment(order.id, 500));
    for (const sql of [
      "update public.payments set amount_paise=5", "delete from public.payments", "truncate public.payments",
      "insert into public.payments(id,order_id,amount_paise,payment_date,recorded_by) values(gen_random_uuid(),gen_random_uuid(),100,current_date,gen_random_uuid())",
      "update public.orders set cash_on_delivery=true",
    ]) await expect(db.query(sql)).rejects.toThrow(/permission denied/);
    await actAs(other);
    expect((await db.query("select * from public.payments")).rows).toHaveLength(0);
    expect((await db.query("select * from public.order_payment_summary")).rows).toHaveLength(0);
    expect((await db.query<{ details: unknown }>("select public.get_order_payments($1) as details", [order.id])).rows[0].details).toBeNull();
    expect((await db.query<{ summaries: unknown }>("select public.list_payment_summaries() as summaries")).rows[0].summaries).toEqual([]);
    await expect(record(payment(order.id, 1000))).rejects.toThrow("Owner access required");
    await expect(db.query("select public.record_payment('{\"id\":\"malformed\"}'::jsonb)")).rejects.toThrow("Owner access required");
    await expect(db.query("select public.set_cash_on_delivery($1, true, 0)", [order.id])).rejects.toThrow("Owner access required");
    for (const role of ["anon", "service_role"]) {
      await db.exec(`reset role; set role ${role}`);
      await expect(db.query("select * from public.payments")).rejects.toThrow(/permission denied/);
      await expect(db.query("select * from public.order_payment_summary")).rejects.toThrow(/permission denied/);
      await expect(db.query("select public.get_order_payments($1)", [order.id])).rejects.toThrow(/permission denied/);
      await expect(db.query("select public.list_payment_summaries()")).rejects.toThrow(/permission denied/);
      await expect(record(payment(order.id, 1000))).rejects.toThrow(/permission denied/);
      await expect(db.query("select public.set_cash_on_delivery($1, true, 0)", [order.id])).rejects.toThrow(/permission denied/);
    }
  });

  it("rejects stale full-balance attempts but returns an original successful request after changes", async () => {
    const order = sample();
    order.cakes[1].price_paise = 20000;
    order.revision = await save(order);
    const stale = payment(order.id, 110000, { expected_balance_paise: 110000 });
    const partial = payment(order.id, 20000);
    await record(partial);
    await expect(record(stale)).rejects.toThrow("Order balance changed elsewhere");
    const stalePrice = payment(order.id, 90000, { expected_balance_paise: 90000 });
    order.cakes[1].price_paise = 30000;
    order.request_id = crypto.randomUUID();
    order.revision = await save(order);
    await expect(record(stalePrice)).rejects.toThrow("Order balance changed elsewhere");
    const settled = payment(order.id, 100000, { expected_balance_paise: 100000 });
    expect(await record(settled)).toBe(settled.id);
    expect(await paymentSummary(order.id)).toMatchObject({ paid_paise: 120000, balance_paise: 0, payment_status: "paid" });
    await record(payment(order.id, 15000, { supersedes_id: partial.id, correction_reason: "Actual amount" }));
    expect(await record(settled)).toBe(settled.id);
    await expect(record({ ...settled, expected_balance_paise: null })).rejects.toThrow("Payment request already used");
    expect(await paymentSummary(order.id)).toMatchObject({ paid_paise: 115000, balance_paise: 5000 });
    const { rows } = await db.query<{ details: { payment_revision: number; summary: PaymentSummary; history: PaymentInput[] } }>(
      "select public.get_order_payments($1) as details", [order.id],
    );
    expect(rows[0].details).toMatchObject({ payment_revision: 3, summary: { paid_paise: 115000, balance_paise: 5000 } });
    expect(rows[0].details.history).toHaveLength(3);
    expect(rows[0].details.history.find((entry) => entry.id === settled.id)?.expected_balance_paise).toBe(100000);
    expect((await db.query<{ summaries: PaymentSummary[] }>("select public.list_payment_summaries() as summaries")).rows[0].summaries).toEqual([rows[0].details.summary]);
  });

  it("serializes expectation changes independently and clears COD when switching to pickup", async () => {
    const order = sample();
    order.cakes[1].price_paise = 20000;
    order.revision = await save(order);
    await db.query("select public.set_cash_on_delivery($1, true, 0)", [order.id]);
    await db.query("select public.set_cash_on_delivery($1, true, 0)", [order.id]);
    await db.query("select public.set_cash_on_delivery($1, false, 1)", [order.id]);
    await expect(db.query("select public.set_cash_on_delivery($1, true, 0)", [order.id])).rejects.toThrow("Payment expectation changed elsewhere");
    await db.query("select public.set_cash_on_delivery($1, true, 2)", [order.id]);
    order.fulfillment = "pickup";
    order.delivery_fee_paise = 0;
    order.request_id = crypto.randomUUID();
    order.revision = await save(order);
    expect(await paymentSummary(order.id)).toMatchObject({ cash_on_delivery: false, collection_status: "outstanding", total_paise: 100000 });
    order.fulfillment = "delivery";
    order.delivery_fee_paise = 10000;
    order.request_id = crypto.randomUUID();
    await save(order);
    expect(await paymentSummary(order.id)).toMatchObject({ cash_on_delivery: false, collection_status: "outstanding", total_paise: 110000 });
    await expect(db.query("select public.set_cash_on_delivery($1, true, 3)", [order.id])).rejects.toThrow("Payment expectation changed elsewhere");
    expect((await db.query("select payment_revision,revision from public.orders where id=$1", [order.id])).rows[0]).toMatchObject({ payment_revision: 4, revision: 3 });
  });

  it("returns complete history and totals from a single snapshot beyond the former pagination size", async () => {
    const order = sample();
    order.cakes[1].price_paise = 20000;
    await save(order);
    await db.query(`select public.record_payment(jsonb_build_object(
      'id',gen_random_uuid(),'order_id',$1::uuid,'amount_paise',1,'payment_date',$2::date))
      from generate_series(1,205)`, [order.id, localDate()]);
    const { rows } = await db.query<{ details: { payment_revision: number; summary: PaymentSummary; history: PaymentInput[] } }>(
      "select public.get_order_payments($1) as details", [order.id],
    );
    expect(rows[0].details.history).toHaveLength(205);
    expect(new Set(rows[0].details.history.map((entry) => entry.id)).size).toBe(205);
    expect(rows[0].details).toMatchObject({ payment_revision: 205, summary: { paid_paise: 205, balance_paise: 109795 } });
  });
  it("groups finalized outstanding balances without double counting COD or completed orders", async () => {
    const cod = sample();
    cod.cakes[1].price_paise = 20000;
    cod.revision = await save(cod);
    await db.query("select public.set_cash_on_delivery($1, true, 0)", [cod.id]);
    await record(payment(cod.id, 10000));

    const delivered = sample();
    delivered.cakes[1].price_paise = 20000;
    delivered.revision = await save(delivered);
    delivered.cakes.forEach((cake) => { cake.prepared = true; });
    delivered.status = "completed";
    delivered.request_id = crypto.randomUUID();
    await save(delivered);

    const pickup = sample();
    pickup.fulfillment = "pickup";
    pickup.delivery_fee_paise = 0;
    pickup.cakes[1].price_paise = 20000;
    await save(pickup);
    await expect(db.query("select public.set_cash_on_delivery($1, true, 0)", [pickup.id])).rejects.toThrow("A delivery order is required");
    const overpayment = payment(pickup.id, 101000, { method: "upi" });
    await record(overpayment);
    expect(await paymentSummary(pickup.id)).toMatchObject({ payment_status: "overpaid", credit_paise: 1000 });

    const pending = sample();
    await save(pending);
    const free = sample();
    free.fulfillment = "pickup";
    free.delivery_fee_paise = 0;
    free.cakes.forEach((cake) => { cake.price_paise = 0; });
    await save(free);
    expect(await paymentSummary(free.id)).toMatchObject({ total_paise: 0, payment_status: "paid", balance_paise: 0 });

    const rows = await Promise.all([cod, delivered, pickup, pending, free].map((order) => paymentSummary(order.id)));
    expect(summarizePayments(rows)).toEqual({
      receivedPaise: 111000, creditPaise: 1000, outstandingPaise: 210000,
      expectedCodPaise: 100000, unpaidDeliveredPaise: 110000,
      unpaidPickedUpPaise: 0, otherOutstandingPaise: 0, pendingPriceOrders: 1,
    });
  });
});

describe("atomic order migration and owner policies", () => {
  it("saves a multi-cake confirmation and single reminder; retry is idempotent", async () => {
    const order = sample();
    expect(await save(order)).toBe(1);
    expect(await save(order)).toBe(1);
    expect(
      (await db.query("select id from public.cake_items")).rows,
    ).toHaveLength(2);
    const rows = (
      await db.query<{ kind: string; scheduled_at: Date; state: string }>(
        "select kind,scheduled_at,state from public.reminders",
      )
    ).rows;
    expect(rows).toHaveLength(1);
    expect(rows[0].state).toBe("pending");
    expect(rows[0].kind).toBe("preceding_evening");
    expect(new Date(rows[0].scheduled_at).toISOString()).toBe(
      primaryReminder(order.due_date!, new Date()).scheduled_at,
    );
    expect(
      (
        await db.query(
          "select price_paise from public.cake_items where price_paise is null",
        )
      ).rows,
    ).toHaveLength(1);
  });
  it("edits a requirement in place, preserves another checkbox, and reuses the customer", async () => {
    const order = sample();
    order.revision = await save(order);
    const first = order.cakes[0].requirements[0];
    order.cakes[0].requirements[0] = { ...first, label: "Pink roses" };
    order.request_id = crypto.randomUUID();
    order.revision = await save(order);
    const rows = (
      await db.query<{ id: string; label: string; done: boolean }>(
        "select id,label,done from public.checklist_items order by position",
      )
    ).rows;
    expect(rows).toEqual([
      { id: first.id, label: "Pink roses", done: false },
      {
        id: order.cakes[0].requirements[1].id,
        label: "Vanilla decoration",
        done: true,
      },
    ]);
    expect(
      (await db.query("select id from public.reminders")).rows,
    ).toHaveLength(1);
    const second = sample();
    second.customer = order.customer;
    await save(second);
    expect(
      (await db.query("select id from public.customers")).rows,
    ).toHaveLength(1);
    expect((await db.query("select id from public.orders")).rows).toHaveLength(
      2,
    );
  });
  it("invalidates old reminders on rescheduling and stops pending reminders on cancellation", async () => {
    const order = sample();
    order.revision = await save(order);
    order.due_date = localDate();
    order.request_id = crypto.randomUUID();
    order.revision = await save(order);
    const rows = (
      await db.query<{ kind: string; state: string }>(
        "select kind,state from public.reminders order by schedule_revision",
      )
    ).rows;
    expect(rows).toEqual([
      { kind: "preceding_evening", state: "invalidated" },
      { kind: "urgent", state: "pending" },
    ]);
    order.status = "cancelled";
    order.request_id = crypto.randomUUID();
    await save(order);
    expect(
      (await db.query("select id from public.reminders where state='pending'"))
        .rows,
    ).toHaveLength(0);
  });
  it("retains agreed cake prices when a rate changes", async () => {
    const order = sample();
    await save(order);
    await db.exec(
      "reset role; insert into public.rate_card(weight_kg,tier,base_price_paise) values(0.5,'simple',50000); update public.rate_card set base_price_paise=65000;",
    );
    await actAs(owner);
    const result = (
      await db.query<{ price_paise: number; base_price_paise: number }>(
        "select price_paise,base_price_paise from public.cake_items where id=$1",
        [order.cakes[0].id],
      )
    ).rows[0];
    expect(Number(result.price_paise)).toBe(80000);
    expect(Number(result.base_price_paise)).toBe(50000);
  });
  it("loads synthetic fixtures and reviews an inquiry without confirming it", async () => {
    await db.exec("reset role");
    await db.exec(readFileSync("supabase/seed.sql", "utf8"));
    await actAs(owner);
    const inquiryId = "20000000-0000-4000-8000-000000000004";
    const customer = {
      id: "10000000-0000-4000-8000-000000000002",
      name: "Sample Aarav",
      phone: "0000000001",
    };
    const cake = {
      ...newCake(),
      id: "30000000-0000-4000-8000-000000000005",
      flavour: "Red velvet",
      design: "Reference pending",
    };
    const order: Order = {
      ...newOrder(),
      id: inquiryId,
      revision: 1,
      status: "inquiry",
      source: "website",
      customer,
      requested_date: addDays(localDate(), 5),
      occasion: "Celebration",
      cakes: [cake],
      reviewed_at: new Date().toISOString(),
    };
    expect(await save(order)).toBe(2);
    const row = (
      await db.query<{ status: string; reviewed_at: Date }>(
        "select status,reviewed_at from public.orders where id=$1",
        [inquiryId],
      )
    ).rows[0];
    expect(row.status).toBe("inquiry");
    expect(row.reviewed_at).toBeTruthy();
    expect(
      (
        await db.query("select id from public.reminders where order_id=$1", [
          inquiryId,
        ])
      ).rows,
    ).toHaveLength(0);
  });
  it("allows completion without cake-prepared flags and retains reminders history", async () => {
    const order = sample();
    order.revision = await save(order);
    expect(await save({ ...order, status: "completed", request_id: crypto.randomUUID() })).toBe(2);
    expect((await db.query("select state from public.reminders where order_id=$1", [order.id])).rows).toEqual([{ state: "invalidated" }]);
    expect((await db.query("select prepared from public.cake_items where order_id=$1", [order.id])).rows).toEqual([{ prepared: false }, { prepared: false }]);
  });
  it("rolls back an invalid cake and rejects stale concurrent edits", async () => {
    const order = sample();
    order.cakes[0].requirements[0].label = "";
    await expect(save(order)).rejects.toThrow();
    expect((await db.query("select id from public.orders")).rows).toHaveLength(
      0,
    );
    expect(
      (await db.query("select id from public.customers")).rows,
    ).toHaveLength(0);
    order.cakes[0].requirements[0].label = "Pink roses";
    await save(order);
    await expect(
      save({ ...order, request_id: crypto.randomUUID() }),
    ).rejects.toThrow("Order changed elsewhere");
  });
  it("denies direct writes and non-owner access including storage", async () => {
    const order = sample();
    await save(order);
    await expect(
      db.query("update public.orders set status='completed'"),
    ).rejects.toThrow(/permission denied/);
    await db.query(
      "insert into storage.objects(bucket_id,name) values('cake-references','private.jpg')",
    );
    await actAs(other);
    expect((await db.query("select id from public.orders")).rows).toHaveLength(
      0,
    );
    expect(
      (await db.query("select id from public.customers")).rows,
    ).toHaveLength(0);
    expect(
      (await db.query("select name from storage.objects")).rows,
    ).toHaveLength(0);
    await expect(save(sample())).rejects.toThrow("Owner access required");
    await db.exec("reset role; set role anon");
    await expect(db.query("select id from public.orders")).rejects.toThrow(
      /permission denied/,
    );
    await expect(
      db.query("select public.save_order($1::jsonb)", [
        JSON.stringify(sample()),
      ]),
    ).rejects.toThrow(/permission denied/);
  });

  it("grants only the required M1 table and function privileges despite platform defaults", async () => {
    await db.exec("reset role");
    const readTables = [
      "owner_account",
      "customers",
      "orders",
      "cake_items",
      "checklist_items",
      "reminders",
      "push_subscriptions",
      "payments",
      "order_payment_summary",
    ];
    const allTables = [...readTables, "cake_references", "rate_card"];
    const privileges = [
      "SELECT",
      "INSERT",
      "UPDATE",
      "DELETE",
      "TRUNCATE",
      "REFERENCES",
      "TRIGGER",
      "MAINTAIN",
    ];
    const result = await db.query<{
      role_name: string;
      table_name: string;
      privilege: string;
      allowed: boolean;
    }>(
      `
      select role_name, table_name, privilege,
        has_table_privilege(role_name, 'public.' || table_name, privilege) as allowed
      from unnest($1::text[]) role_name
      cross join unnest($2::text[]) table_name
      cross join unnest($3::text[]) privilege
    `,
      [["anon", "authenticated", "service_role"], allTables, privileges],
    );
    for (const row of result.rows) {
      const expected =
        row.role_name === "authenticated" &&
        ((readTables.includes(row.table_name) && row.privilege === "SELECT") ||
          (row.table_name === "push_subscriptions" &&
            ["INSERT", "UPDATE"].includes(row.privilege)));
      expect(
        row.allowed,
        `${row.role_name} ${row.privilege} ${row.table_name}`,
      ).toBe(expected);
    }
    const functions = await db.query<{
      role_name: string;
      can_save: boolean;
      can_check_owner: boolean;
      can_record_payment: boolean;
      can_set_cash_on_delivery: boolean;
    }>(
      `
      select role_name,
        has_function_privilege(role_name, 'public.save_order(jsonb)', 'EXECUTE') as can_save,
        has_function_privilege(role_name, 'private.is_owner()', 'EXECUTE') as can_check_owner,
        has_function_privilege(role_name, 'public.record_payment(jsonb)', 'EXECUTE') as can_record_payment,
        has_function_privilege(role_name, 'public.set_cash_on_delivery(uuid,boolean,bigint)', 'EXECUTE') as can_set_cash_on_delivery
      from unnest($1::text[]) role_name
    `,
      [["anon", "authenticated", "service_role"]],
    );
    for (const row of functions.rows) {
      expect(row.can_save).toBe(row.role_name === "authenticated");
      expect(row.can_check_owner).toBe(row.role_name === "authenticated");
      expect(row.can_record_payment).toBe(row.role_name === "authenticated");
      expect(row.can_set_cash_on_delivery).toBe(row.role_name === "authenticated");
    }
    await db.exec("set role service_role");
    await expect(db.query("select id from public.orders")).rejects.toThrow(
      /permission denied/,
    );
    await expect(save(sample())).rejects.toThrow(/permission denied/);
  });

  it("lets the owner register, refresh and disable a push subscription without granting deletion", async () => {
    const account = await db.query<{ user_id: string }>(
      "select user_id from public.owner_account",
    );
    expect(account.rows).toEqual([{ user_id: owner }]);
    const endpoint = "https://fcm.googleapis.com/synthetic-endpoint";
    const upsert = `insert into public.push_subscriptions(endpoint,user_id,p256dh,auth_secret,active)
      values ($1,$2,'sample-key','sample-secret',true)
      on conflict(endpoint) do update set active = excluded.active, p256dh = excluded.p256dh`;
    await db.query(upsert, [endpoint, owner]);
    await db.query(
      "update public.push_subscriptions set active = false where endpoint = $1",
      [endpoint],
    );
    expect(
      (
        await db.query<{ active: boolean }>(
          "select active from public.push_subscriptions where endpoint = $1",
          [endpoint],
        )
      ).rows,
    ).toEqual([{ active: false }]);
    await db.query(upsert, [endpoint, owner]);
    expect(
      (
        await db.query<{ active: boolean }>(
          "select active from public.push_subscriptions where endpoint = $1",
          [endpoint],
        )
      ).rows,
    ).toEqual([{ active: true }]);
    await expect(
      db.query("delete from public.push_subscriptions where endpoint = $1", [
        endpoint,
      ]),
    ).rejects.toThrow(/permission denied/);
    await actAs(other);
    expect(
      (await db.query("select endpoint from public.push_subscriptions")).rows,
    ).toHaveLength(0);
    await expect(
      db.query(upsert, [
        "https://fcm.googleapis.com/other-synthetic-endpoint",
        other,
      ]),
    ).rejects.toThrow(/row-level security/);
  });
});


describe("Day 7 narrow lifecycle actions", () => {
  async function status(orderId: string, revision: number, target: string, requestId = crypto.randomUUID()) {
    const result = await db.query<{ change_order_status: number }>(
      "select public.change_order_status($1,$2,$3,$4)", [orderId, revision, target, requestId],
    );
    return result.rows[0].change_order_status;
  }

  it("marks done without prep checks, preserves the outstanding balance, and undoes with a new reminder", async () => {
    const order = sample();
    order.cakes[1].price_paise = 20000;
    expect(await save(order)).toBe(1);
    const receipt = payment(order.id, 50000);
    await record(receipt);
    const before = (await db.query("select * from public.cake_items where order_id=$1 order by position", [order.id])).rows;
    const doneId = crypto.randomUUID();
    expect(await status(order.id, 1, "completed", doneId)).toBe(2);
    expect(await status(order.id, 1, "completed", doneId)).toBe(2);
    expect(await paymentSummary(order.id)).toMatchObject({ order_status: "completed", paid_paise: 50000, outstanding_paise: 60000 });
    expect((await db.query("select state from public.reminders where order_id=$1", [order.id])).rows).toEqual([{ state: "invalidated" }]);
    expect(await status(order.id, 2, "confirmed")).toBe(3);
    expect(await status(order.id, 1, "completed", doneId)).toBe(2);
    expect(await paymentSummary(order.id)).toMatchObject({ order_status: "confirmed", paid_paise: 50000, outstanding_paise: 60000 });
    expect((await db.query("select * from public.cake_items where order_id=$1 order by position", [order.id])).rows).toEqual(before);
    expect((await db.query("select schedule_revision,state from public.reminders where order_id=$1 order by schedule_revision", [order.id])).rows).toEqual([
      { schedule_revision: 1, state: "invalidated" }, { schedule_revision: 2, state: "pending" },
    ]);
    expect((await db.query("select from_status,to_status,revision from public.order_status_history where order_id=$1 order by revision", [order.id])).rows).toEqual([
      { from_status: "draft", to_status: "confirmed", revision: 1 },
      { from_status: "confirmed", to_status: "completed", revision: 2 },
      { from_status: "completed", to_status: "confirmed", revision: 3 },
    ]);
  });

  it("cancels without refunding, rejects stale competing actions, and keeps receipt history", async () => {
    const order = sample();
    order.cakes[1].price_paise = 20000;
    await save(order);
    const receipt = payment(order.id, 50000);
    await record(receipt);
    const cancelId = crypto.randomUUID();
    expect(await status(order.id, 1, "cancelled", cancelId)).toBe(2);
    await expect(status(order.id, 1, "completed")).rejects.toMatchObject({ code: "40001" });
    await expect(status(order.id, 1, "completed", cancelId)).rejects.toMatchObject({ code: "22023" });
    await expect(status(order.id, 2, "confirmed")).rejects.toMatchObject({ code: "22023" });
    expect(await paymentSummary(order.id)).toMatchObject({ order_status: "cancelled", paid_paise: 50000, outstanding_paise: 0, collection_status: "excluded" });
    expect((await db.query("select id from public.payments where order_id=$1", [order.id])).rows).toEqual([{ id: receipt.id }]);
    expect((await db.query("select state from public.reminders where order_id=$1", [order.id])).rows).toEqual([{ state: "invalidated" }]);
  });

  it("keeps authorization at the database and rejects obsolete and invalid transitions", async () => {
    const order = sample();
    expect(await save(order)).toBe(1);
    await expect(save({ ...order, revision: 1, request_id: crypto.randomUUID(), status: "preparing" })).rejects.toThrow("Invalid status transition");
    await expect(status(order.id, 1, "ready")).rejects.toMatchObject({ code: "22023" });
    await actAs(other);
    await expect(status(order.id, 1, "completed")).rejects.toMatchObject({ code: "42501" });
    expect((await db.query("select * from public.order_status_history where order_id=$1", [order.id])).rows).toEqual([]);
    await db.exec("reset role; set role anon");
    await expect(status(order.id, 1, "completed")).rejects.toMatchObject({ code: "42501" });
    await actAs(owner);
    const draft = newOrder();
    expect(await save(draft)).toBe(1);
    await expect(status(draft.id, 1, "completed")).rejects.toMatchObject({ code: "22023" });
    expect(await status(draft.id, 1, "cancelled")).toBe(2);
  });
});
