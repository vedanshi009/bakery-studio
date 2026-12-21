import Link from "next/link";
import { formatPrice, orderTotal, outstanding, type Order } from "@/lib/domain";

export function dateLabel(date: string | null) {
  if (!date) return "Date pending";
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    weekday: "short",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}
export function timeLabel(time: string | null) {
  if (!time) return "";
  const [h, m] = time.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

export default function OrderCard({
  order,
  urgent = false,
}: {
  order: Order;
  urgent?: boolean;
}) {
  const remaining = outstanding(order);
  const prepared = order.cakes.filter((c) => c.prepared).length;
  const openRequirements = order.cakes.flatMap((cake, index) =>
    cake.requirements
      .filter((r) => !r.done)
      .map((r) => ({
        id: r.id,
        label:
          order.cakes.length > 1 ? `Cake ${index + 1}: ${r.label}` : r.label,
      })),
  );
  return (
    <Link
      href={`/studio/orders/${order.id}`}
      className={`order-card ${urgent ? "urgent-card" : ""}`}
    >
      <div className="row spread">
        <span className="card-date">
          {dateLabel(order.due_date ?? order.requested_date)}
          {order.fulfillment_time && ` · ${timeLabel(order.fulfillment_time)}`}
        </span>
        <span className={`status status-${order.status}`}>
          {urgent && "Urgent · "}
          {order.status === "inquiry" && !order.reviewed_at
            ? "Unread inquiry"
            : order.status}
        </span>
      </div>
      <div className="row spread align-start">
        <div>
          <h3>{order.customer?.name ?? "Customer pending"}</h3>
          <p className="muted">
            {order.occasion || "Cake order"} · {order.fulfillment}
          </p>
        </div>
        <strong className="price">{formatPrice(orderTotal(order))}</strong>
      </div>
      <div className="cake-summary">
        {order.cakes.length ? (
          order.cakes.map((cake) => (
            <div key={cake.id} className="row">
              <span
                aria-hidden="true"
                className={cake.prepared ? "prepared-dot" : "cake-dot"}
              >
                {cake.prepared ? "✓" : "◦"}
              </span>
              <span>
                {cake.flavour || "Flavour pending"}
                {cake.weight_kg && ` · ${cake.weight_kg} kg`}
              </span>
              {cake.inscription && (
                <span className="muted ellipsis">“{cake.inscription}”</span>
              )}
            </div>
          ))
        ) : (
          <p className="muted">Cake details pending</p>
        )}
      </div>
      {openRequirements.length > 0 && (
        <ul className="open-requirements">
          {openRequirements.slice(0, 3).map((r) => (
            <li key={r.id}>{r.label}</li>
          ))}
          {openRequirements.length > 3 && (
            <li>+ {openRequirements.length - 3} more</li>
          )}
        </ul>
      )}
      <div className="card-footer">
        <span>
          {prepared}/{order.cakes.length} prepared
        </span>
        <span className={remaining ? "attention-text" : "muted"}>
          {remaining
            ? `${remaining} requirement${remaining === 1 ? "" : "s"} left`
            : "All requirements checked"}{" "}
          <span aria-hidden="true">›</span>
        </span>
      </div>
    </Link>
  );
}
