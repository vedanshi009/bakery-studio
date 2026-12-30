import { describe, expect, it } from "vitest";
import {
  addDays,
  allowedStatuses,
  DELIVERY_FEE,
  dueGroup,
  displayStatus,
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
import { formatPaymentAmount, parsePaymentAmount, paymentInputSchema, summarizePayments, type PaymentSummary } from "../src/lib/payments";
import { paymentAttemptKey, readPaymentAttempts } from "../src/lib/payment-recovery";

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
  it("requires a customer name but normalizes missing or blank phones to null", () => {
    const order = {
      ...newOrder(),
      status: "confirmed" as const,
      due_date: "2026-12-27",
      customer: { id: crypto.randomUUID(), name: "Riya", phone: null },
    };
    expect(orderSchema.parse(order).customer?.phone).toBeNull();
    expect(orderSchema.parse({ ...order, customer: { ...order.customer, phone: "  " } }).customer?.phone).toBeNull();
    expect(orderSchema.parse({ ...order, customer: { id: order.customer.id, name: "Riya" } }).customer?.phone).toBeNull();
    expect(orderSchema.safeParse({ ...order, customer: { ...order.customer, name: "" } }).success).toBe(false);
    expect(orderSchema.safeParse({ ...order, customer: { ...order.customer, phone: "1".repeat(41) } }).success).toBe(false);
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
    expect(allowedStatuses("completed")).toEqual(["completed", "confirmed"]);
    expect(allowedStatuses("confirmed")).not.toContain("preparing");
    expect(allowedStatuses("confirmed")).not.toContain("ready");
    expect(displayStatus("preparing")).toBe("Confirmed");
    expect(displayStatus("ready")).toBe("Confirmed");
    expect(displayStatus("completed")).toBe("Done");
    expect(orderSchema.safeParse({ ...order, customer: { id: crypto.randomUUID(), name: "Sample", phone: null }, due_date: "2026-12-27", status: "completed", cakes: [newCake()] }).success).toBe(true);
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
    expect(dueGroup({ ...order, status: "completed" }, now)).toBe("other");
    expect(dueGroup({ ...order, status: "cancelled" }, now)).toBe("other");
    expect(dueGroup({ ...order, status: "preparing" }, now)).toBe("today");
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
  it.each([
    "https://web.push.apple.com/Qexample",
    "https://web-1.push.apple.com/Qexample",
    "https://updates.push.services.mozilla.com/wpush/example",
    "https://push.services.mozilla.com/wpush/example",
  ])("accepts supported push endpoint %s", (endpoint) => {
    expect(supportedEndpoint(endpoint)).toBe(true);
  });

  it.each([
    "https://web.push.apple.com.evil.invalid/",
    "https://web.evilpush.apple.com/",
    "https://push.apple.com/",
    "https://web.push.apple.com@127.0.0.1/",
    "https://user@web.push.apple.com/",
    "https://web.push.apple.com:8080/",
    "http://web.push.apple.com/",
    "ftp://web.push.apple.com/",
  ])("rejects unsafe push endpoint %s", (endpoint) => {
    expect(supportedEndpoint(endpoint)).toBe(false);
  });

  it("restricts push requests to supported secure services", () => {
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

describe("manual payment input", () => {
  it("converts decimal rupees to exact integer paise and rejects invalid precision", () => {
    expect(parsePaymentAmount("125.50")).toBe(12550);
    expect(parsePaymentAmount("0.01")).toBe(1);
    expect(parsePaymentAmount("0")).toBe(0);
    expect(parsePaymentAmount("31000000")).toBe(3100000000);
    for (const invalid of ["", "-1", "1.001", "NaN", "1e3", "31000000.01"]) {
      expect(parsePaymentAmount(invalid)).toBeNull();
    }
  });

  it("accepts optional methods, requires a correction reason and permits zero only for a correction", () => {
    const receipt = {
      id: crypto.randomUUID(), order_id: crypto.randomUUID(), amount_paise: 5000,
      method: null, payment_date: "2026-12-22", supersedes_id: null, correction_reason: null,
    };
    expect(paymentInputSchema.safeParse(receipt).success).toBe(true);
    expect(paymentInputSchema.safeParse({ ...receipt, amount_paise: 0 }).success).toBe(false);
    expect(paymentInputSchema.safeParse({ ...receipt, method: "upi", amount_paise: 5000 }).success).toBe(true);
    expect(paymentInputSchema.safeParse({ ...receipt, supersedes_id: crypto.randomUUID() }).success).toBe(false);
    expect(paymentInputSchema.safeParse({ ...receipt, amount_paise: 0, supersedes_id: crypto.randomUUID(), correction_reason: "Entered in error" }).success).toBe(true);
    expect(paymentInputSchema.safeParse({ ...receipt, expected_balance_paise: 5000 }).success).toBe(true);
    expect(paymentInputSchema.safeParse({ ...receipt, expected_balance_paise: 6000 }).success).toBe(false);
  });

  it("recovers the exact submitted request after reload and removes confirmed versions without losing another tab's attempt", () => {
    const ownerId = crypto.randomUUID();
    const orderId = crypto.randomUUID();
    const first = paymentInputSchema.parse({
      id: crypto.randomUUID(), order_id: orderId, amount_paise: 5000,
      method: "cash", payment_date: "2026-12-22", supersedes_id: null, correction_reason: null,
      expected_balance_paise: 5000,
    });
    const second = { ...first, id: crypto.randomUUID(), amount_paise: 3000, expected_balance_paise: null };
    const otherOwner = crypto.randomUUID();
    const values = new Map([
      [paymentAttemptKey(ownerId, orderId, first.id), JSON.stringify(first)],
      [paymentAttemptKey(ownerId, orderId, second.id), JSON.stringify(second)],
      [paymentAttemptKey(otherOwner, orderId, first.id), JSON.stringify(first)],
      [paymentAttemptKey(ownerId, orderId, "broken"), "invalid-json"],
    ]);
    const storage = {
      get length() { return values.size; },
      key: (index: number) => [...values.keys()][index] ?? null,
      getItem: (key: string) => values.get(key) ?? null,
      removeItem: (key: string) => { values.delete(key); },
    };
    expect(readPaymentAttempts(storage, ownerId, orderId, new Set())).toEqual([first, second]);
    expect(readPaymentAttempts(storage, ownerId, orderId, new Set([first.id]))).toEqual([second]);
    expect(values.has(paymentAttemptKey(ownerId, orderId, first.id))).toBe(false);
    expect(values.has(paymentAttemptKey(otherOwner, orderId, first.id))).toBe(true);
  });

  it("formats exact paise and rejects aggregate overflow instead of rounding balances", () => {
    expect(formatPaymentAmount(157575)).toBe("₹1,575.75");
    expect(formatPaymentAmount(Number.MAX_SAFE_INTEGER)).toBe("₹9,00,71,99,25,47,409.91");
    const row: PaymentSummary = {
      order_id: crypto.randomUUID(), customer_id: null, customer_name: null, due_date: null,
      order_status: "completed", fulfillment: "pickup", cash_on_delivery: false,
      total_paise: 0, paid_paise: Number.MAX_SAFE_INTEGER, balance_paise: 0,
      credit_paise: Number.MAX_SAFE_INTEGER, outstanding_paise: 0,
      payment_status: "overpaid", collection_status: "settled",
    };
    expect(summarizePayments([row]).receivedPaise).toBe(Number.MAX_SAFE_INTEGER);
    expect(() => summarizePayments([row, { ...row, paid_paise: 1, credit_paise: 1 }])).toThrow("supported precision");
    expect(() => summarizePayments([{ ...row, paid_paise: Number.MAX_SAFE_INTEGER + 1 }])).toThrow("supported precision");
  });
});
