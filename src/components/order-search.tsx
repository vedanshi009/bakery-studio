"use client";
import { useState } from "react";
import { sortOrders, type Order } from "@/lib/domain";
import OrderCard from "./order-card";

export default function OrderSearch({ orders }: { orders: Order[] }) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const filtered = sortOrders(
    orders.filter((order) => {
      const match =
        `${order.customer?.name ?? ""} ${order.customer?.phone ?? ""} ${order.occasion} ${order.cakes.map((c) => c.flavour).join(" ")}`
          .toLowerCase()
          .includes(query.toLowerCase().trim());
      return match && (status === "all" || order.status === status);
    }),
  );
  return (
    <>
      <div className="panel fields search-panel">
        <label>
          Search orders
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Customer, phone or cake"
          />
        </label>
        <label>
          Status
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="all">All orders</option>
            {[
              "draft",
              "inquiry",
              "confirmed",
              "preparing",
              "ready",
              "completed",
              "cancelled",
            ].map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="cards order-grid">
        {filtered.map((o) => (
          <OrderCard key={o.id} order={o} />
        ))}
        {!filtered.length && <p className="empty">No matching orders.</p>}
      </div>
    </>
  );
}
