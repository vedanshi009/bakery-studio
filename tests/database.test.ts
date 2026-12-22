import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { beforeAll, afterAll, beforeEach, describe, it, expect } from "vitest";
import {
  newOrder,
  newCake,
  localDate,
  addDays,
  primaryReminder,
  type Order,
} from "../src/lib/domain";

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
  await db.query("insert into public.owner_account(user_id) values ($1)", [
    owner,
  ]);
});
beforeEach(async () => {
  await db.exec(
    "reset role; truncate public.reminders,public.checklist_items,public.cake_references,public.cake_items,public.orders,public.customers,public.rate_card,storage.objects restart identity cascade;",
  );
  await actAs(owner);
});
afterAll(async () => {
  await db?.close();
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
  it("prevents completing an unprepared order and rolls back invalid mutations", async () => {
    const order = sample();
    order.revision = await save(order);
    await expect(
      save({ ...order, status: "completed", request_id: crypto.randomUUID() }),
    ).rejects.toThrow("Every cake");
    const current = (
      await db.query<{ revision: number; status: string }>(
        "select revision,status from public.orders",
      )
    ).rows[0];
    expect(current).toEqual({ revision: 1, status: "confirmed" });
    order.cakes.forEach((c) => (c.prepared = true));
    order.status = "completed";
    order.request_id = crypto.randomUUID();
    expect(await save(order)).toBe(2);
    expect(
      (await db.query("select id from public.reminders where state='pending'"))
        .rows,
    ).toHaveLength(0);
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
    }>(
      `
      select role_name,
        has_function_privilege(role_name, 'public.save_order(jsonb)', 'EXECUTE') as can_save,
        has_function_privilege(role_name, 'private.is_owner()', 'EXECUTE') as can_check_owner
      from unnest($1::text[]) role_name
    `,
      [["anon", "authenticated", "service_role"]],
    );
    for (const row of functions.rows) {
      expect(row.can_save).toBe(row.role_name === "authenticated");
      expect(row.can_check_owner).toBe(row.role_name === "authenticated");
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
