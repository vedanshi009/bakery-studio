import { formatPrice, type Order } from "@/lib/domain";

export default function SavedOrderSummary({ order }: { order: Order }) {
  return <section className="fields saved-order-summary" aria-label="Saved cake details">
    <div className="row spread"><h2>Cakes</h2><span className="muted">{order.cakes.length} {order.cakes.length === 1 ? "cake" : "cakes"}</span></div>
    {!order.cakes.length && <p className="muted">No cakes added yet.</p>}
    {order.cakes.map((cake, index) => <details className="panel saved-cake" key={cake.id}>
      <summary><span className="cake-summary-icon" aria-hidden="true">🍰</span><span className="saved-cake-copy"><strong>{cake.flavour || `Cake ${index + 1}`}</strong><small>{cake.weight_kg === null ? "Weight pending" : `${cake.weight_kg} kg`} · {formatPrice(cake.price_paise)}</small>{cake.design && <small>{cake.design}</small>}{cake.inscription && <small>“{cake.inscription}”</small>}{cake.notes && <small>{cake.notes}</small>}</span>{cake.requirements.length > 0 && <span className="saved-cake-state">{cake.requirements.filter(r => !r.done).length} open checks</span>}</summary>
      <div className="fields saved-cake-body"><h3>Preparation checklist</h3>{cake.requirements.length ? <ul className="saved-checklist">{cake.requirements.map(r => <li key={r.id}><span aria-hidden="true">{r.done ? "✓" : "○"}</span><span>{r.label}{r.note && <small>{r.note}</small>}</span></li>)}</ul> : <p className="muted">No preparation requirements.</p>}<p className="muted">Use Edit order to change cake details or requirements.</p></div>
    </details>)}
  </section>;
}
