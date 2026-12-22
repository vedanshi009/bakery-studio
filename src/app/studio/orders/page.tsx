import Link from "next/link";
import { listOrders } from "@/lib/orders";
import OrderSearch from "@/components/order-search";
export default async function OrdersPage() {
  const orders = await listOrders();
  return (
    <>
      <div className="page-heading orders-heading">
        <div>
          <h1>Orders</h1>
        </div>
        <Link className="primary" href="/studio/orders/new">
          + New order
        </Link>
      </div>
      <OrderSearch orders={orders} />
    </>
  );
}
