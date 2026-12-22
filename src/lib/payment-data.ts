import "server-only";
import { requireOwner } from "./supabase";
import { hasExactPaymentAmounts, summarizePayments, type Payment, type PaymentSummary } from "./payments";

export async function getOrderPayments(
  client: Awaited<ReturnType<typeof requireOwner>>["client"],
  orderId: string,
): Promise<
  | { ok: true; summary: PaymentSummary; history: Payment[]; payment_revision: number }
  | { ok: false; error: string }
> {
  const { data, error } = await client.rpc("get_order_payments", { oid: orderId });
  if (error || !data) {
    return {
      ok: false,
      error: error?.code === "PGRST202" || error?.code === "PGRST205" || error?.code === "42P01"
        ? "Apply the payment database migrations to enable payment tracking."
        : "Could not load payments. Refresh to try again.",
    };
  }
  const snapshot = data as { summary: PaymentSummary; history: Payment[]; payment_revision: number };
  if (!hasExactPaymentAmounts(snapshot.summary) || !Number.isSafeInteger(snapshot.payment_revision)) {
    return { ok: false, error: "Payment amounts exceed supported precision." };
  }
  return { ok: true, ...snapshot };
}

// Consumers can filter by due date, collection status, or customer for Today
// and Payments; all orders are included so completed balances remain visible.
export async function listPaymentSummaries() {
  const { client } = await requireOwner();
  const { data, error } = await client.rpc("list_payment_summaries");
  if (error || !Array.isArray(data)) throw new Error("Could not load payment summaries. Please try again.");
  const orders = data as PaymentSummary[];
  return { orders, totals: summarizePayments(orders) };
}
