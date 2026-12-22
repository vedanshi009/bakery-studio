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
    </>
  );
}
