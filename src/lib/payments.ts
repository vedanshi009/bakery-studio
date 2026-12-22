import { z } from "zod";
import type { Status } from "./domain";

// The largest order supported by the existing 30-cake order schema.
export const MAX_PAYMENT_PAISE = 3_100_000_000;
export const paymentMethods = ["cash", "upi", "other"] as const;
export type PaymentMethod = (typeof paymentMethods)[number];
export const paymentMethodLabels: Record<PaymentMethod, string> = {
  cash: "Cash",
  upi: "GPay/UPI",
  other: "Other",
};

export const paymentInputSchema = z.object({
  id: z.uuid(),
  order_id: z.uuid(),
  amount_paise: z.number().int().min(0).max(MAX_PAYMENT_PAISE),
  method: z.enum(paymentMethods).nullable(),
  payment_date: z.iso.date(),
  supersedes_id: z.uuid().nullable(),
  correction_reason: z.string().trim().min(1).max(500).nullable(),
  expected_balance_paise: z.number().int().positive().max(MAX_PAYMENT_PAISE).nullable().default(null),
}).superRefine((payment, ctx) => {
  if (!payment.supersedes_id && payment.amount_paise === 0) {
    ctx.addIssue({ code: "custom", path: ["amount_paise"], message: "Enter a positive payment amount." });
  }
  if (Boolean(payment.supersedes_id) !== Boolean(payment.correction_reason)) {
    ctx.addIssue({ code: "custom", path: ["correction_reason"], message: "Enter a reason for the correction." });
  }
  if (payment.expected_balance_paise !== null &&
    (payment.supersedes_id !== null || payment.amount_paise !== payment.expected_balance_paise)) {
    ctx.addIssue({ code: "custom", path: ["expected_balance_paise"], message: "The full-balance amount must match the expected balance." });
  }
});

export type PaymentInput = z.infer<typeof paymentInputSchema>;
export type Payment = PaymentInput & {
  recorded_at: string;
  recorded_by: string;
};

export const paymentStatusLabels = {
  price_pending: "Price pending",
  unpaid: "Unpaid",
  partially_paid: "Partially paid",
  paid: "Paid",
  overpaid: "Overpaid / credit",
} as const;

export const collectionStatusLabels = {
  excluded: "Outside outstanding totals",
  price_pending: "Balance pending final price",
  settled: "No balance to collect",
  unpaid_delivered: "Delivered · balance unpaid",
  unpaid_picked_up: "Picked up · balance unpaid",
  expected_cod: "Payment expected on delivery",
  outstanding: "Outstanding balance",
} as const;

// Mirrors the security-invoker order_payment_summary view. Only persisted order
// prices and the current version of each receipt contribute to these values.
export type PaymentSummary = {
  order_id: string;
  customer_id: string | null;
  customer_name: string | null;
  due_date: string | null;
  order_status: Status;
  fulfillment: "pickup" | "delivery";
  cash_on_delivery: boolean;
  total_paise: number | null;
  paid_paise: number;
  balance_paise: number | null;
  credit_paise: number | null;
  payment_status: keyof typeof paymentStatusLabels;
  collection_status: keyof typeof collectionStatusLabels;
  outstanding_paise: number | null;
};

export function parsePaymentAmount(value: string): number | null {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  const paise = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(paise) && paise <= MAX_PAYMENT_PAISE ? paise : null;
}

export function hasExactPaymentAmounts(order: PaymentSummary) {
  return Number.isSafeInteger(order.paid_paise) && order.paid_paise >= 0 &&
    [order.total_paise, order.balance_paise, order.credit_paise, order.outstanding_paise]
    .every((value) => value === null || (Number.isSafeInteger(value) && value >= 0));
}

export function formatPaymentAmount(paise: number | null) {
  if (paise === null) return "Price pending";
  // Format whole rupees and remaining paise separately to avoid a fractional
  // floating-point rounding error for a large, otherwise exact fresh balance.
  const whole = BigInt(paise) / 100n;
  const remainder = BigInt(paise) % 100n;
  const formatted = new Intl.NumberFormat("en-IN", {
    style: "currency", currency: "INR", maximumFractionDigits: 0, minimumFractionDigits: 0,
  }).format(whole);
  return remainder === 0n ? formatted : `${formatted}.${String(remainder).padStart(2, "0").replace(/0$/, "")}`;
}

function addPaise(left: number, right: number) {
  const total = left + right;
  if (!Number.isSafeInteger(total)) throw new Error("Payment totals exceed supported precision.");
  return total;
}

export function summarizePayments(orders: readonly PaymentSummary[]) {
  return orders.reduce((totals, order) => {
    if (!hasExactPaymentAmounts(order)) throw new Error("Payment amounts exceed supported precision.");
    const outstanding = order.outstanding_paise ?? 0;
    totals.receivedPaise = addPaise(totals.receivedPaise, order.paid_paise);
    totals.creditPaise = addPaise(totals.creditPaise, order.credit_paise ?? 0);
    totals.outstandingPaise = addPaise(totals.outstandingPaise, outstanding);
    if (order.collection_status === "expected_cod") totals.expectedCodPaise = addPaise(totals.expectedCodPaise, outstanding);
    if (order.collection_status === "unpaid_delivered") totals.unpaidDeliveredPaise = addPaise(totals.unpaidDeliveredPaise, outstanding);
    if (order.collection_status === "unpaid_picked_up") totals.unpaidPickedUpPaise = addPaise(totals.unpaidPickedUpPaise, outstanding);
    if (order.collection_status === "outstanding") totals.otherOutstandingPaise = addPaise(totals.otherOutstandingPaise, outstanding);
    if (order.collection_status === "price_pending") totals.pendingPriceOrders += 1;
    return totals;
  }, {
    receivedPaise: 0,
    creditPaise: 0,
    outstandingPaise: 0,
    expectedCodPaise: 0,
    unpaidDeliveredPaise: 0,
    unpaidPickedUpPaise: 0,
    otherOutstandingPaise: 0,
    pendingPriceOrders: 0,
  });
}
