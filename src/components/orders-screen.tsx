import type { OrderView } from "@/lib/orders";
import Link from "next/link";
import OrderSearch from "@/components/order-search";
export default function OrdersView({ orders }: { orders: OrderView[] }) {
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
