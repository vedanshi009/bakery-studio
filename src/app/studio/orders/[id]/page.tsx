import { notFound } from "next/navigation";
import { requireOwner } from "@/lib/supabase";
import { getOrder, listCustomers } from "@/lib/orders";
import OrderEditor from "@/components/order-editor";
export default async function OrderPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { user } = await requireOwner();
  const [order, customers] = await Promise.all([getOrder(id), listCustomers()]);
  if (!order) notFound();
  return (
    <OrderEditor
      key={`${order.id}:${order.revision}`}
      initial={order}
      customers={customers}
      ownerId={user.id}
      isNew={false}
    />
  );
}
