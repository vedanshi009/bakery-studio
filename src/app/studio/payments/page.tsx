import Link from "next/link";
import { listPaymentSummaries } from "@/lib/payment-data";
import { formatPaymentAmount, paymentStatusLabels, summarizePayments, type PaymentSummary } from "@/lib/payments";

export default async function PaymentsPage({ searchParams }: { searchParams: Promise<{ customer?: string | string[] }> }) {
  const { customer } = await searchParams;
  const { orders, totals } = await listPaymentSummaries();
  const groups = new Map<string, PaymentSummary[]>();
  for (const order of orders) {
    const key = order.customer_id ?? `order:${order.order_id}`;
    const group = groups.get(key) ?? [];
    group.push(order);
    groups.set(key, group);
  }
  const customers = [...groups.entries()].map(([key, rows]) => ({ key, rows, totals: summarizePayments(rows) }))
    .sort((a, b) => b.totals.outstandingPaise - a.totals.outstandingPaise);
  const visible = typeof customer === "string" ? customers.filter(c => c.key === customer) : customers;
  return <div className="fields">
    <header className="page-heading"><p className="eyebrow">Studio ledger</p><h1>Payments</h1><p className="muted">Know what has come in and what is still due.</p></header>
    <section className="payment-hero"><span>Total outstanding</span><strong className="payment-balance">{formatPaymentAmount(totals.outstandingPaise)}</strong><div className="payment-metrics"><div><span>Received</span><strong>{formatPaymentAmount(totals.receivedPaise)}</strong></div><div><span>Price pending</span><strong>{totals.pendingPriceOrders} orders</strong></div></div></section>
    <h2>{typeof customer === "string" ? "Customer payment history" : "By customer"}</h2>
    {typeof customer === "string" && <Link className="text-button" href="/studio/payments">← All customers</Link>}
    {!visible.length && <p className="muted">No orders yet.</p>}
    {visible.map(({key, rows, totals: customerTotals}) => <details className="panel ledger-customer" key={key} open={typeof customer === "string" ? true : undefined}>
      <summary><span><strong>{rows[0].customer_name ?? "Customer not specified"}</strong><small>{rows.length} orders · {customerTotals.pendingPriceOrders ? `${customerTotals.pendingPriceOrders} price pending` : `${formatPaymentAmount(customerTotals.receivedPaise)} received`}</small></span><strong>{formatPaymentAmount(customerTotals.outstandingPaise)} due</strong></summary>
      <div className="fields ledger-orders">{[...rows].sort((a,b) => (b.outstanding_paise ?? 0) - (a.outstanding_paise ?? 0)).map(order => <Link className="ledger-order" key={order.order_id} href={`/studio/orders/${order.order_id}#payments`}><span><strong>{order.due_date ?? "Date pending"}</strong><small>{order.order_status === "cancelled" ? "Cancelled · " + formatPaymentAmount(order.paid_paise) + " received" : paymentStatusLabels[order.payment_status] + " · " + formatPaymentAmount(order.total_paise)}</small></span><span>{order.order_status === "cancelled" ? "Not due" : order.balance_paise === null ? "Pending" : formatPaymentAmount(order.balance_paise)} →</span></Link>)}</div>
    </details>)}
  </div>;
}
