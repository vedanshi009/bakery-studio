import { displayStatus, isActive } from "@/lib/domain";
import Link from "next/link";
import SavedOrderSummary from "@/components/saved-order-summary";
import { dateLabel, timeLabel } from "@/components/order-card";
import { notFound } from "next/navigation";
import { requireOwner } from "@/lib/supabase";
import { getOrder, listCustomers } from "@/lib/orders";
import { getOrderPayments } from "@/lib/payment-data";
import OrderEditor from "@/components/order-editor";
import PaymentPanel from "@/components/payment-panel";
export default async function OrderPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { user, client } = await requireOwner();
  const [order, customers, payments] = await Promise.all([
    getOrder(id),
    listCustomers(),
    getOrderPayments(client, id),
  ]);
  if (!order) notFound();
  return (
    <>
      <header className="page-heading saved-order-heading"><Link href="/studio/orders" className="back-link">← Orders</Link><div className="row spread"><h1>{order.customer?.name || "Order"}</h1><span className={`status status-${isActive(order.status) ? "confirmed" : order.status}`}>{displayStatus(order.status)}</span></div><p className="muted">{dateLabel(order.due_date)}{order.fulfillment_time && ` · ${timeLabel(order.fulfillment_time)}`} · {order.fulfillment}</p>{order.occasion && <p>{order.occasion}</p>}{order.fulfillment === "delivery" && order.delivery_address && <p>{order.delivery_address}</p>}{order.customer && <Link className="text-button" href={`/studio/payments?customer=${order.customer.id}`}>Customer payment history →</Link>}</header>
      <OrderEditor
        key={`${order.id}:${order.revision}`}
        initial={order}
        customers={customers}
        ownerId={user.id}
        isNew={false}
      />
      {payments.ok ? (
        <PaymentPanel
          key={`${user.id}:${order.id}`}
          ownerId={user.id}
          summary={payments.summary}
          history={payments.history}
          paymentRevision={payments.payment_revision}
        />
      ) : (
        <section className="panel fields mt-4">
          <h2>Payments</h2>
          <p className="notice">{payments.error}</p>
        </section>
      )}
      <SavedOrderSummary order={order} />
    </>
  );
}
