import "server-only";
import { requireOwner } from "./supabase";
import type { Order, Customer, Cake, Requirement } from "./domain";

const orderSelection =
  "*, customer:customers(id,name,phone), cakes:cake_items(*, requirements:checklist_items(*)), reminders(kind,schedule_revision,state)";
export type OrderView = Order & { urgent: boolean };
type JoinedOrder = Omit<
  Order,
  "request_id" | "cakes" | "customer" | "fulfillment_time"
> & {
  last_request_id: string | null;
  schedule_revision: number;
  fulfillment_time: string | null;
  customer: Customer | null;
  cakes: (Omit<Cake, "requirements"> & {
    position: number;
    requirements: (Requirement & { position: number })[];
  })[];
  reminders: { kind: string; schedule_revision: number; state: string }[];
};

function fromDatabase(row: JoinedOrder): OrderView {
  return {
    id: row.id,
    revision: row.revision,
    request_id: row.last_request_id ?? row.id,
    urgent: row.reminders.some(
      (r) =>
        r.kind === "urgent" &&
        r.schedule_revision === row.schedule_revision &&
        r.state !== "invalidated",
    ),
    customer: row.customer,
    source: row.source,
    status: row.status,
    requested_date: row.requested_date,
    due_date: row.due_date,
    fulfillment_time: row.fulfillment_time?.slice(0, 5) ?? null,
    occasion: row.occasion,
    fulfillment: row.fulfillment,
    delivery_address: row.delivery_address,
    delivery_fee_paise: row.delivery_fee_paise,
    reviewed_at: row.reviewed_at,
    transcript: row.transcript,
    cakes: row.cakes
      .sort((a, b) => a.position - b.position)
      .map((cake) => ({
        id: cake.id,
        flavour: cake.flavour,
        weight_kg: cake.weight_kg === null ? null : Number(cake.weight_kg),
        design: cake.design,
        inscription: cake.inscription,
        notes: cake.notes,
        tier: cake.tier,
        base_price_paise: cake.base_price_paise,
        price_paise: cake.price_paise,
        prepared: cake.prepared,
        requirements: cake.requirements
          .sort((a, b) => a.position - b.position)
          .map((r) => ({
            id: r.id,
            label: r.label,
            type: r.type,
            done: r.done,
            note: r.note,
          })),
      })),
  };
}

export async function listOrders(activeOnly = false) {
  const { client } = await requireOwner();
  const orders: OrderView[] = [];
  const pageSize = 200;
  for (let offset = 0; ; offset += pageSize) {
    let query = client
      .from("orders")
      .select(orderSelection)
      .eq("reminders.kind", "urgent")
      .neq("reminders.state", "invalidated")
      .order("id")
      .range(offset, offset + pageSize - 1);
    if (activeOnly)
      query = query.in("status", [
        "confirmed",
        "preparing",
        "ready",
        "inquiry",
      ]);
    const { data, error } = await query;
    if (error) throw new Error("Could not load orders. Please try again.");
    orders.push(...(data as unknown as JoinedOrder[]).map(fromDatabase));
    if (data.length < pageSize) return orders;
  }
}

export async function getOrder(id: string) {
  const { client } = await requireOwner();
  const { data, error } = await client
    .from("orders")
    .select(orderSelection)
    .eq("reminders.kind", "urgent")
    .neq("reminders.state", "invalidated")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error("Could not load this order. Please try again.");
  return data ? fromDatabase(data as unknown as JoinedOrder) : null;
}

export async function listCustomers(): Promise<Customer[]> {
  const { client } = await requireOwner();
  const customers: Customer[] = [];
  const pageSize = 200;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await client
      .from("customers")
      .select("id,name,phone")
      .order("id")
      .range(offset, offset + pageSize - 1);
    if (error) throw new Error("Could not load customers. Please try again.");
    customers.push(...data);
    if (data.length < pageSize)
      return customers.sort((a, b) => a.name.localeCompare(b.name));
  }
}

export async function listReminders() {
  const { client } = await requireOwner();
  const { data, error } = await client
    .from("reminders")
    .select("id,order_id,kind,scheduled_at")
    .in("state", ["pending", "claimed"])
    .gte("scheduled_at", new Date().toISOString())
    .order("scheduled_at", { ascending: true });
  if (error) throw new Error("Could not load scheduled reminders.");
  return data;
}
