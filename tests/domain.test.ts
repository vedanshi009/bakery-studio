import { describe, expect, it } from "vitest";
import {
  addDays,
  allowedStatuses,
  DELIVERY_FEE,
  dueGroup,
  formatPrice,
  localDate,
  newCake,
  newOrder,
  orderSchema,
  orderTotal,
  outstanding,
  primaryReminder,
} from "../src/lib/domain";
import { supportedEndpoint } from "../src/lib/push";

describe("bakery order rules", () => {
  it("allows undated drafts and requires customer and date for confirmation", () => {
    const draft = newOrder();
    expect(orderSchema.safeParse(draft).success).toBe(true);
    expect(
      orderSchema.safeParse({ ...draft, status: "confirmed" }).success,
    ).toBe(false);
    expect(
      orderSchema.safeParse({
        ...draft,
        status: "confirmed",
        due_date: "2026-12-21",
        customer: {
          id: crypto.randomUUID(),
          name: "Sample Riya",
          phone: "0000000000",
        },
      }).success,
    ).toBe(true);
  });
  it("preserves unknown price, zero price, multiple cake prices and delivery fee distinctly", () => {
    const draft = newOrder();
    draft.fulfillment = "delivery";
    draft.delivery_fee_paise = DELIVERY_FEE;
    draft.cakes = [{ ...newCake(), price_paise: 80000 }, newCake()];
    expect(orderTotal(draft)).toBeNull();
    expect(formatPrice(orderTotal(draft))).toBe("Price pending");
    draft.cakes[1].price_paise = 0;
    expect(orderTotal(draft)).toBe(90000);
    draft.cakes[1].price_paise = 150000;
    draft.delivery_fee_paise = 15000;
    expect(orderTotal(draft)).toBe(245000);
    expect(
      orderSchema.safeParse({ ...draft, fulfillment: "pickup" }).success,
    ).toBe(false);
  });
  it("keeps preparation requirements separate from cake and order completion", () => {
    const order = newOrder();
    order.cakes[0].requirements = [
      {
        id: crypto.randomUUID(),
        label: "Pink flowers",
        type: "decoration",
        done: false,
        note: "",
      },
    ];
    order.cakes[0].prepared = true;
    expect(outstanding(order)).toBe(1);
    expect(allowedStatuses("draft")).not.toContain("completed");
    expect(allowedStatuses("completed")).toEqual(["completed"]);
    expect(
      orderSchema.safeParse({ ...order, status: "ready", cakes: [newCake()] })
        .success,
    ).toBe(false);
  });
  it("classifies dates with Asia/Kolkata midnight and blank pickup time", () => {
    const now = new Date("2026-12-20T19:00:00Z");
    expect(localDate(now)).toBe("2026-12-21");
    const order = {
      ...newOrder(),
      status: "confirmed" as const,
      due_date: "2026-12-21",
    };
    expect(dueGroup(order, now)).toBe("today");
    expect(dueGroup({ ...order, due_date: "2026-12-20" }, now)).toBe("overdue");
    expect(
      dueGroup({ ...order, due_date: addDays(localDate(now), 1) }, now),
    ).toBe("tomorrow");
    expect(dueGroup({ ...order, fulfillment_time: "00:15" }, now)).toBe(
      "overdue",
    );
    expect(dueGroup({ ...order, status: "inquiry" }, now)).toBe("inquiries");
    expect(
      dueGroup(
        { ...order, status: "inquiry", reviewed_at: now.toISOString() },
        now,
      ),
    ).toBe("other");
  });
  it("schedules the preceding evening and immediate late/same-day reminders", () => {
    expect(
      primaryReminder("2026-12-21", new Date("2026-12-20T12:00:00Z")),
    ).toEqual({
      kind: "preceding_evening",
      scheduled_at: "2026-12-20T12:30:00.000Z",
    });
    const late = new Date("2026-12-20T12:30:00Z");
    expect(primaryReminder("2026-12-21", late)).toEqual({
      kind: "urgent",
      scheduled_at: late.toISOString(),
    });
    expect(primaryReminder("2026-12-20", late).kind).toBe("urgent");
  });
  it("restricts push requests to supported secure Android services", () => {
    expect(
      supportedEndpoint("https://fcm.googleapis.com/fcm/send/example"),
    ).toBe(true);
    expect(supportedEndpoint("http://localhost:8080/")).toBe(false);
    expect(supportedEndpoint("https://fcm.googleapis.com.evil.invalid/")).toBe(
      false,
    );
    expect(supportedEndpoint("https://user@fcm.googleapis.com/")).toBe(false);
  });
});
