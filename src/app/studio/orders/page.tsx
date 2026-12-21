import Link from "next/link";
import { listOrders } from "@/lib/orders";
import OrderSearch from "@/components/order-search";
export default async function OrdersPage() {
  const orders = await listOrders();
  return (
    <>
      <div className="page-heading row spread align-start">
        <div>
          <h1>Orders</h1>
          <p className="muted">Find every order and its details.</p>
        </div>
        <Link className="secondary" href="/studio/orders/new">
          + New
        </Link>
      </div>
      <OrderSearch orders={orders} />
    </>
  );
}
