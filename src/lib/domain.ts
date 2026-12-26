import { z } from "zod";

export const TIME_ZONE = "Asia/Kolkata";
export const DELIVERY_FEE = 10_000;
export const statuses = [
  "draft",
  "inquiry",
  "confirmed",
  "preparing",
  "ready",
  "completed",
  "cancelled",
] as const;
export type Status = (typeof statuses)[number];
export const requirementTypes = [
  "ingredient",
  "decoration",
  "requirement",
  "question",
] as const;
const text = (max: number) => z.string().trim().max(max);
const date = z.iso.date().nullable();
const money = z.number().int().nonnegative().max(100_000_000).nullable();
export const customerSchema = z.object({
  id: z.uuid(),
  name: text(150).min(1),
  // Normalize a blank or omitted phone to null, not a fabricated number.
  phone: text(40).nullable().optional().transform((phone) => phone || null),
});
export const requirementSchema = z.object({
  id: z.uuid(),
  label: text(500).min(1),
  type: z.enum(requirementTypes),
  done: z.boolean(),
  note: text(1000),
});
export const cakeSchema = z.object({
  id: z.uuid(),
  flavour: text(150),
  weight_kg: z.number().positive().max(100).nullable(),
  design: text(1000),
  inscription: z.string().max(500),
  notes: text(2000),
  tier: z.enum(["simple", "standard", "special"]).nullable(),
  base_price_paise: money,
  price_paise: money,
  prepared: z.boolean(),
  requirements: z.array(requirementSchema).max(100),
});
export const orderSchema = z
  .object({
    id: z.uuid(),
    revision: z.number().int().nonnegative(),
    request_id: z.uuid(),
    customer: customerSchema.nullable(),
    source: z.enum(["phone", "whatsapp", "other", "website"]),
    requested_date: date,
    due_date: date,
    fulfillment_time: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
      .nullable(),
    occasion: text(150),
    fulfillment: z.enum(["pickup", "delivery"]),
    delivery_address: text(1000),
    delivery_fee_paise: money.refine((v) => v !== null),
    status: z.enum(statuses),
    reviewed_at: z.iso.datetime({ offset: true }).nullable(),
    transcript: z.string().max(10000),
    cakes: z.array(cakeSchema).max(30),
  })
  .superRefine((order, ctx) => {
    if (isActive(order.status) || order.status === "completed") {
      if (!order.customer || !order.due_date || !order.cakes.length)
        ctx.addIssue({
          code: "custom",
          path: ["due_date"],
          message:
            "A confirmed order needs a customer, date and at least one cake.",
        });
    }
    if (order.fulfillment === "pickup" && order.delivery_fee_paise !== 0)
      ctx.addIssue({
        code: "custom",
        path: ["delivery_fee_paise"],
        message: "Pickup has no delivery charge.",
      });
    if (
      ["ready", "completed"].includes(order.status) &&
      (!order.cakes.length || order.cakes.some((c) => !c.prepared))
    )
      ctx.addIssue({
        code: "custom",
        path: ["cakes"],
        message: "Mark every cake prepared first.",
      });
    const ids = [
      ...order.cakes.map((c) => c.id),
      ...order.cakes.flatMap((c) => c.requirements.map((r) => r.id)),
    ];
    if (new Set(ids).size !== ids.length)
      ctx.addIssue({
        code: "custom",
        path: ["cakes"],
        message: "Duplicate cake or requirement identifiers.",
      });
  });
export type Customer = z.infer<typeof customerSchema>;
export type Requirement = z.infer<typeof requirementSchema>;
export type Cake = z.infer<typeof cakeSchema>;
export type Order = z.infer<typeof orderSchema>;
export function isActive(status: Status) {
  return status === "confirmed" || status === "preparing" || status === "ready";
}
export function allowedStatuses(status: Status): Status[] {
  const transitions: Record<Status, Status[]> = {
    draft: ["draft", "confirmed", "cancelled"],
    inquiry: ["inquiry", "confirmed", "cancelled"],
    confirmed: ["confirmed", "preparing", "ready", "completed", "cancelled"],
    preparing: ["preparing", "ready", "completed", "cancelled"],
    ready: ["ready", "preparing", "completed", "cancelled"],
    completed: ["completed"],
    cancelled: ["cancelled"],
  };
  return transitions[status];
}
export function orderTotal(order: Order): number | null {
  if (!order.cakes.length || order.cakes.some((c) => c.price_paise === null))
    return null;
  return order.cakes.reduce(
    (sum, cake) => sum + (cake.price_paise ?? 0),
    order.delivery_fee_paise ?? 0,
  );
}
export function formatPrice(paise: number | null) {
  return paise === null
    ? "Price pending"
    : new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        maximumFractionDigits: 2,
        minimumFractionDigits: 0,
      }).format(paise / 100);
}
export function localDate(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
export function addDays(day: string, amount: number) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}
export function localInstant(date: string, time: string) {
  return new Date(`${date}T${time}:00+05:30`);
}
export function primaryReminder(dueDate: string, now: Date) {
  const scheduled = localInstant(addDays(dueDate, -1), "18:00");
  return scheduled <= now
    ? { kind: "urgent" as const, scheduled_at: now.toISOString() }
    : {
        kind: "preceding_evening" as const,
        scheduled_at: scheduled.toISOString(),
      };
}
export function dueGroup(order: Order, now = new Date()) {
  if (order.status === "inquiry" && !order.reviewed_at) return "inquiries";
  if (!isActive(order.status) || !order.due_date) return "other";
  const today = localDate(now);
  if (
    order.due_date < today ||
    (order.due_date === today &&
      order.fulfillment_time &&
      localInstant(today, order.fulfillment_time) < now)
  )
    return "overdue";
  if (order.due_date === today) return "today";
  if (order.due_date === addDays(today, 1)) return "tomorrow";
  return "upcoming";
}
export function sortOrders<T extends Order>(orders: T[]) {
  return [...orders].sort(
    (a, b) =>
      (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999") ||
      (a.fulfillment_time ?? "99:99").localeCompare(
        b.fulfillment_time ?? "99:99",
      ),
  );
}
export function outstanding(order: Order) {
  return order.cakes.flatMap((c) => c.requirements).filter((r) => !r.done)
    .length;
}
export function newCake(): Cake {
  return {
    id: crypto.randomUUID(),
    flavour: "",
    weight_kg: null,
    design: "",
    inscription: "",
    notes: "",
    tier: null,
    base_price_paise: null,
    price_paise: null,
    prepared: false,
    requirements: [],
  };
}
export function newOrder(): Order {
  return {
    id: crypto.randomUUID(),
    request_id: crypto.randomUUID(),
    revision: 0,
    customer: null,
    source: "phone",
    requested_date: null,
    due_date: null,
    fulfillment_time: null,
    occasion: "",
    fulfillment: "pickup",
    delivery_address: "",
    delivery_fee_paise: 0,
    status: "draft",
    reviewed_at: null,
    transcript: "",
    cakes: [newCake()],
  };
}
