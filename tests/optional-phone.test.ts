import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { newOrder, orderSchema } from "../src/lib/domain";

it("allows two distinct same-name customers without phones through the existing order RPC", async () => {
  const db = new PGlite();
  try {
    // Minimal local Supabase interfaces needed by the existing core migration.
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth to authenticated,anon;
      create schema storage; create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);
      alter table storage.objects enable row level security;
    `);
    const owner = crypto.randomUUID();
    await db.query("insert into auth.users values ($1)", [owner]);
    await db.exec(readFileSync("supabase/migrations/202612200001_core.sql", "utf8"));
    await db.query("insert into public.owner_account(user_id) values ($1)", [owner]);
    const oldCustomer = crypto.randomUUID();
    await db.query("insert into public.customers(id,name,phone) values ($1,'Existing customer','1234567890')", [oldCustomer]);
    await db.exec(readFileSync("supabase/migrations/202612250001_optional_customer_phone.sql", "utf8"));
    expect((await db.query("select phone from public.customers where id=$1", [oldCustomer])).rows).toEqual([{ phone: "1234567890" }]);
    await db.exec("set role authenticated");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [owner]);
    for (let i = 0; i < 2; i++) {
      const order = orderSchema.parse({
        ...newOrder(),
        status: "confirmed",
        due_date: "2026-12-27",
        customer: { id: crypto.randomUUID(), name: "Riya", phone: null },
      });
      const saved = await db.query("select public.save_order($1::jsonb)", [JSON.stringify(order)]);
      expect(saved.rows).toEqual([{ save_order: 1 }]);
    }
    const customers = await db.query("select id, phone, phone_normalized from public.customers where name='Riya'");
    expect(customers.rows).toHaveLength(2);
    expect(customers.rows[0]).toMatchObject({ phone: null, phone_normalized: null });
    expect(customers.rows[1]).toMatchObject({ phone: null, phone_normalized: null });
    expect(customers.rows[0]).not.toEqual(customers.rows[1]);
  } finally {
    await db.close();
  }
}, 60_000);
