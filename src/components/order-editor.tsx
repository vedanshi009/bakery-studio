"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { saveOrder } from "@/app/actions";
import {
  allowedStatuses,
  DELIVERY_FEE,
  formatPrice,
  newCake,
  orderSchema,
  orderTotal,
  requirementTypes,
  type Cake,
  type Customer,
  type Order,
  type Requirement,
  type Status,
} from "@/lib/domain";

const toPaise = (value: string) =>
  value === "" ? null : Math.round(Number(value) * 100);
const rupees = (value: number | null) => (value === null ? "" : value / 100);
const blankCustomer = (): Customer => ({
  id: crypto.randomUUID(),
  name: "",
  phone: "",
});

function CustomerInput({
  customer,
  customers,
  onChange,
  disabled,
}: {
  customer: Customer | null;
  customers: Customer[];
  onChange: (c: Customer | null) => void;
  disabled: boolean;
}) {
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const selected = customer && customers.some((c) => c.id === customer.id);
  const normalized = query.replace(/[^0-9]/g, "");
  const matching = query.trim()
    ? customers
        .filter(
          (c) =>
            c.name.toLowerCase().includes(query.trim().toLowerCase()) ||
            (normalized && c.phone.replace(/[^0-9]/g, "").includes(normalized)),
        )
        .slice(0, 8)
    : [];
  return (
    <section className="panel fields">
      <h2>Customer</h2>
      {customer && (selected || disabled) ? (
        <div className="selection row spread">
          <div>
            <strong>{customer.name}</strong>
            <p className="muted">{customer.phone}</p>
          </div>
          {!disabled && (
            <button
              type="button"
              className="text-button"
              onClick={() => {
                onChange(null);
                setAdding(false);
              }}
            >
              Change
            </button>
          )}
        </div>
      ) : !adding && !customer && !disabled ? (
        <>
          <label>
            Find an existing customer
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Name or phone number"
            />
          </label>
          {query.trim() && (
            <div className="customer-results">
              {matching.map((c) => (
                <button
                  type="button"
                  key={c.id}
                  onClick={() => {
                    onChange(c);
                    setQuery("");
                  }}
                >
                  <strong>{c.name}</strong>
                  <span>{c.phone}</span>
                </button>
              ))}
              {matching.length === 0 && (
                <p className="muted">No matching customer.</p>
              )}
            </div>
          )}
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setAdding(true);
              onChange(blankCustomer());
            }}
          >
            + Add new customer
          </button>
        </>
      ) : customer ? (
        <>
          <label>
            Name
            <input
              value={customer.name}
              onChange={(e) => onChange({ ...customer, name: e.target.value })}
              maxLength={150}
              autoComplete="off"
              disabled={disabled}
            />
          </label>
          <label>
            Phone
            <input
              type="tel"
              value={customer.phone}
              onChange={(e) => onChange({ ...customer, phone: e.target.value })}
              maxLength={40}
              autoComplete="off"
              disabled={disabled}
            />
          </label>
          {!disabled && (
            <button
              type="button"
              className="text-button"
              onClick={() => {
                onChange(null);
                setAdding(false);
              }}
            >
              Use an existing customer instead
            </button>
          )}
        </>
      ) : (
        <p className="muted">Customer pending</p>
      )}
    </section>
  );
}

function CakeEditor({
  cake,
  index,
  disabled,
  onChange,
  onRemove,
  canRemove,
}: {
  cake: Cake;
  index: number;
  disabled: boolean;
  onChange: (cake: Cake) => void;
  onRemove: () => void;
  canRemove: boolean;
}) {
  const update = (patch: Partial<Cake>) => onChange({ ...cake, ...patch });
  const updateRequirement = (id: string, patch: Partial<Requirement>) =>
    update({
      requirements: cake.requirements.map((r) =>
        r.id === id ? { ...r, ...patch } : r,
      ),
    });
  return (
    <section className="panel fields cake-editor">
      <div className="row spread cake-heading">
        <h2>Cake {index + 1}</h2>
        {canRemove && !disabled && (
          <button
            type="button"
            className="text-button danger"
            onClick={onRemove}
          >
            Remove cake
          </button>
        )}
      </div>
      <div className="fields cake-details">
        <div className="two-columns">
          <label>
            Flavour
            <input
              value={cake.flavour}
              onChange={(e) => update({ flavour: e.target.value })}
              placeholder="Chocolate"
              maxLength={150}
              disabled={disabled}
            />
          </label>
          <label>
            Weight (kg)
            <input
              type="number"
              min="0.001"
              step="0.001"
              max="100"
              inputMode="decimal"
              value={cake.weight_kg ?? ""}
              onChange={(e) =>
                update({
                  weight_kg:
                    e.target.value === "" ? null : Number(e.target.value),
                })
              }
              placeholder="0.5"
              disabled={disabled}
            />
          </label>
        </div>
        <label>
          Design / style
          <input
            value={cake.design}
            onChange={(e) => update({ design: e.target.value })}
            placeholder="Colours, theme, decoration"
            maxLength={1000}
            disabled={disabled}
          />
        </label>
        <label>
          Exact cake inscription
          <input
            value={cake.inscription}
            onChange={(e) => update({ inscription: e.target.value })}
            placeholder="Write exactly as requested"
            maxLength={500}
            disabled={disabled}
          />
        </label>
        <label>
          Special notes
          <textarea
            rows={2}
            value={cake.notes}
            onChange={(e) => update({ notes: e.target.value })}
            placeholder="Dietary requests, details, questions"
            maxLength={2000}
            disabled={disabled}
          />
        </label>
        <label>
          Agreed cake price (₹)
          <input
            type="number"
            min="0"
            step="0.01"
            max="1000000"
            inputMode="decimal"
            value={rupees(cake.price_paise)}
            onChange={(e) => update({ price_paise: toPaise(e.target.value) })}
            placeholder="Price pending"
            disabled={disabled}
          />
        </label>
      </div>
      <div className="fields cake-preparation">
        <div className="requirements">
          <div className="row spread">
            <h3>Preparation requirements</h3>
            <span className="muted">
              {cake.requirements.filter((r) => !r.done).length} left
            </span>
          </div>
          {cake.requirements.map((requirement, i) => (
            <div className="requirement-row" key={requirement.id}>
              <div className="row align-start">
                <label className="check-only">
                  <input
                    aria-label={`Cake ${index + 1}, requirement ${i + 1} completed`}
                    type="checkbox"
                    checked={requirement.done}
                    onChange={(e) =>
                      updateRequirement(requirement.id, {
                        done: e.target.checked,
                      })
                    }
                    disabled={disabled}
                  />
                </label>
                <label className="grow">
                  <span className="sr-only">Requirement {i + 1}</span>
                  <textarea
                    rows={2}
                    value={requirement.label}
                    onChange={(e) =>
                      updateRequirement(requirement.id, {
                        label: e.target.value,
                      })
                    }
                    placeholder="e.g. Pink flowers"
                    maxLength={500}
                    disabled={disabled}
                  />
                </label>
                {!disabled && (
                  <button
                    type="button"
                    className="icon-button danger"
                    aria-label={`Remove requirement ${i + 1}`}
                    onClick={() =>
                      update({
                        requirements: cake.requirements.filter(
                          (r) => r.id !== requirement.id,
                        ),
                      })
                    }
                  >
                    ×
                  </button>
                )}
              </div>
              <div className="requirement-meta">
                <label className="sr-only" htmlFor={`type-${requirement.id}`}>
                  Requirement type
                </label>
                <select
                  id={`type-${requirement.id}`}
                  value={requirement.type}
                  onChange={(e) =>
                    updateRequirement(requirement.id, {
                      type: e.target.value as Requirement["type"],
                    })
                  }
                  disabled={disabled}
                >
                  {requirementTypes.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ))}
          {!cake.requirements.length && (
            <p className="muted">No requirements added yet.</p>
          )}
          {!disabled && (
            <button
              type="button"
              className="secondary"
              onClick={() =>
                update({
                  requirements: [
                    ...cake.requirements,
                    {
                      id: crypto.randomUUID(),
                      label: "",
                      type: "requirement",
                      done: false,
                      note: "",
                    },
                  ],
                })
              }
            >
              + Add requirement
            </button>
          )}
        </div>
        <label className="check-row">
          <input
            type="checkbox"
            checked={cake.prepared}
            onChange={(e) => update({ prepared: e.target.checked })}
            disabled={disabled}
          />{" "}
          <span>Mark this cake prepared</span>
        </label>
      </div>
    </section>
  );
}

type StoredDraft = { order: Order; savedAt: string };
function readDraft(key: string): StoredDraft | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as StoredDraft) : null;
  } catch {
    return null;
  }
}

export default function OrderEditor({
  initial,
  customers,
  ownerId,
  isNew,
}: {
  initial: Order;
  customers: Customer[];
  ownerId: string;
  isNew: boolean;
}) {
  const router = useRouter();
  const [order, setOrder] = useState(initial);
  const [recover, setRecover] = useState<StoredDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState("");
  const [storageFailed, setStorageFailed] = useState(false);
  const inFlight = useRef(false);
  const key = `bakery-draft:${ownerId}:${isNew ? "new" : initial.id}`;
  const closed =
    initial.status === "completed" || initial.status === "cancelled";
  const disabled = saving || closed || Boolean(recover);
  useEffect(() => {
    // Browser storage is read only after hydration; the server never receives a local draft.
    const stored = readDraft(key);
    if (stored && !closed) {
      if (!isNew && stored.order.request_id === initial.request_id) {
        try {
          localStorage.removeItem(key);
        } catch {
          /* Recovery cannot clear browser storage. */
        }
        return;
      }
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setRecover(stored);
    }
  }, [key, closed, isNew, initial.request_id]);
  function persist(next: Order) {
    try {
      localStorage.setItem(
        key,
        JSON.stringify({ order: next, savedAt: new Date().toISOString() }),
      );
      setStorageFailed(false);
    } catch {
      setStorageFailed(true);
    }
  }
  function change(patch: Partial<Order>) {
    const next = { ...order, ...patch, request_id: crypto.randomUUID() };
    setOrder(next);
    setDirty(true);
    setMessage("");
    persist(next);
  }
  function discard() {
    try {
      localStorage.removeItem(key);
    } catch {
      setStorageFailed(true);
    }
    setRecover(null);
  }
  async function submit(status: Status) {
    if (inFlight.current || disabled) return;
    if (
      status === "cancelled" &&
      !window.confirm("Cancel this order? Its pending reminders will stop.")
    )
      return;
    if (
      status === "completed" &&
      !window.confirm("Mark this order now fulfilled by pickup or delivery?")
    )
      return;
    const next = {
      ...order,
      status,
      request_id:
        status === order.status ? order.request_id : crypto.randomUUID(),
    };
    const parsed = orderSchema.safeParse(next);
    if (!parsed.success) {
      setMessage(parsed.error.issues[0]?.message ?? "Review missing details.");
      return;
    }
    inFlight.current = true;
    setSaving(true);
    setMessage("");
    setOrder(next);
    persist(next);
    try {
      const result = await saveOrder(parsed.data);
      if (!result.ok) {
        setMessage(result.error);
        return;
      }
      discard();
      setDirty(false);
      setOrder({ ...next, revision: result.revision });
      setMessage("Saved to the bakery.");
      if (isNew) router.replace(`/studio/orders/${next.id}`);
      router.refresh();
    } catch {
      setMessage(
        "Connection interrupted. Your local draft is retained. Retry saving.",
      );
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }
  const stale =
    recover && !isNew && recover.order.revision !== initial.revision;
  return (
    <div className="editor">
      <div className="page-heading">
        <Link href="/studio/orders" className="back-link">
          ← Orders
        </Link>
        <h1>{isNew ? "New order" : order.customer?.name || "Order details"}</h1>
        <p className="muted">
          {closed
            ? `Order ${initial.status}`
            : dirty
              ? "Unsaved local draft"
              : isNew
                ? "Add cakes and the details that matter."
                : `Saved · ${initial.status}`}
        </p>
      </div>
      {recover && (
        <section className="notice" role="status">
          <strong>Unsaved draft found</strong>
          <p>
            {stale
              ? "A newer server record exists. Review the local details before discarding this copy."
              : "Recover the details from your previous session."}
          </p>
          {stale && (
            <details>
              <summary>View local draft details</summary>
              <pre className="draft-reference">
                {JSON.stringify(recover.order, null, 2)}
              </pre>
            </details>
          )}
          <div className="row wrap">
            {!stale && (
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setOrder(recover.order);
                  setDirty(true);
                  setRecover(null);
                }}
              >
                Restore draft
              </button>
            )}
            <button type="button" className="text-button" onClick={discard}>
              Discard draft
            </button>
          </div>
        </section>
      )}
      {isNew && (
        <section className="voice-preview">
          <div>
            <strong>Speak your order</strong>
            <p>
              Hindi, English and Hinglish voice entry is planned for the next
              prototype.
            </p>
          </div>
          <span aria-hidden="true">🎙</span>
        </section>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit(order.status);
        }}
        className="fields editor-form"
      >
        <fieldset disabled={disabled} className="editor-fieldset">
          <div className="editor-details">
            <CustomerInput
              customer={order.customer}
              customers={customers}
              onChange={(customer) => change({ customer })}
              disabled={disabled}
            />
            <section className="panel fields">
              <h2>Order details</h2>
              <div className="two-columns">
                <label>
                  Due date
                  <input
                    type="date"
                    value={order.due_date ?? ""}
                    onChange={(e) =>
                      change({ due_date: e.target.value || null })
                    }
                  />
                </label>
                <label>
                  Time (optional)
                  <input
                    type="time"
                    value={order.fulfillment_time ?? ""}
                    onChange={(e) =>
                      change({ fulfillment_time: e.target.value || null })
                    }
                  />
                </label>
              </div>
              {order.requested_date && (
                <p className="muted">
                  Customer requested {order.requested_date}
                </p>
              )}
              <label>
                Occasion
                <input
                  value={order.occasion}
                  onChange={(e) => change({ occasion: e.target.value })}
                  placeholder="Birthday, anniversary…"
                  maxLength={150}
                />
              </label>
              <label>
                Received via
                <select
                  value={order.source}
                  onChange={(e) =>
                    change({ source: e.target.value as Order["source"] })
                  }
                >
                  <option value="phone">Phone call</option>
                  <option value="whatsapp">WhatsApp</option>
                  <option value="other">Other</option>
                  <option value="website">Website</option>
                </select>
              </label>
              <div className="segmented" aria-label="Fulfillment method">
                {(["pickup", "delivery"] as const).map((method) => (
                  <button
                    type="button"
                    key={method}
                    className={order.fulfillment === method ? "selected" : ""}
                    aria-pressed={order.fulfillment === method}
                    onClick={() =>
                      change({
                        fulfillment: method,
                        delivery_fee_paise:
                          method === "delivery"
                            ? order.fulfillment === "delivery"
                              ? order.delivery_fee_paise
                              : DELIVERY_FEE
                            : 0,
                      })
                    }
                  >
                    {method === "pickup" ? "Pickup" : "Delivery"}
                  </button>
                ))}
              </div>
              {order.fulfillment === "delivery" && (
                <>
                  <label>
                    Delivery address
                    <textarea
                      rows={2}
                      value={order.delivery_address}
                      onChange={(e) =>
                        change({ delivery_address: e.target.value })
                      }
                      placeholder="Address or pending details"
                      maxLength={1000}
                    />
                  </label>
                  <label>
                    Delivery charge (₹)
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      max="1000000"
                      inputMode="decimal"
                      value={rupees(order.delivery_fee_paise)}
                      onChange={(e) =>
                        change({
                          delivery_fee_paise: toPaise(e.target.value) ?? 0,
                        })
                      }
                    />
                  </label>
                </>
              )}
            </section>
          </div>
          <div className="editor-cakes">
            {order.cakes.map((cake, index) => (
              <CakeEditor
                key={cake.id}
                index={index}
                cake={cake}
                disabled={disabled}
                canRemove={order.cakes.length > 1}
                onRemove={() => {
                  if (
                    window.confirm(
                      `Remove cake ${index + 1} and its requirements?`,
                    )
                  )
                    change({
                      cakes: order.cakes.filter((c) => c.id !== cake.id),
                    });
                }}
                onChange={(next) =>
                  change({
                    cakes: order.cakes.map((c) =>
                      c.id === next.id ? next : c,
                    ),
                  })
                }
              />
            ))}
            {!closed && (
              <button
                type="button"
                className="secondary"
                onClick={() => change({ cakes: [...order.cakes, newCake()] })}
              >
                + Add another cake
              </button>
            )}
          </div>
          <div className="editor-summary">
            <section className="panel total-panel">
              <div className="row spread">
                <span>Cakes subtotal</span>
                <strong>
                  {formatPrice(
                    order.cakes.length &&
                      order.cakes.every((c) => c.price_paise !== null)
                      ? order.cakes.reduce(
                          (sum, c) => sum + (c.price_paise ?? 0),
                          0,
                        )
                      : null,
                  )}
                </strong>
              </div>
              <div className="row spread">
                <span>Delivery charge</span>
                <strong>{formatPrice(order.delivery_fee_paise)}</strong>
              </div>
              <div className="row spread total-line">
                <h2>Order total</h2>
                <strong>{formatPrice(orderTotal(order))}</strong>
              </div>
            </section>
            {initial.status === "inquiry" && (
              <section className="panel fields">
                <h2>Inquiry</h2>
                <p>{order.reviewed_at ? "Reviewed" : "Unread"}</p>
                <button
                  type="button"
                  className="secondary"
                  disabled={Boolean(order.reviewed_at)}
                  onClick={() => {
                    change({ reviewed_at: new Date().toISOString() });
                  }}
                >
                  Mark reviewed
                </button>
                <p className="muted">
                  Save the review or confirm the order after speaking with the
                  customer.
                </p>
              </section>
            )}
            {!closed &&
              initial.status !== "draft" &&
              initial.status !== "inquiry" && (
                <section className="panel fields">
                  <h2>Order status</h2>
                  <label>
                    Overall fulfillment
                    <select
                      value={order.status}
                      onChange={(e) =>
                        change({ status: e.target.value as Status })
                      }
                    >
                      {allowedStatuses(initial.status).map((status) => (
                        <option value={status} key={status}>
                          {status === "completed"
                            ? "Completed (picked up / delivered)"
                            : status === "ready"
                              ? "Ready for pickup / delivery"
                              : status}
                        </option>
                      ))}
                    </select>
                  </label>
                  <p className="muted">
                    Cake preparation checks are separate from pickup or delivery
                    completion.
                  </p>
                </section>
              )}
            {order.transcript && (
              <section className="panel">
                <h2>Original transcript</h2>
                <p className="transcript">{order.transcript}</p>
              </section>
            )}
          </div>
        </fieldset>
        <div className="save-footer">
          {storageFailed && (
            <p className="notice" role="alert">
              Local draft recovery is unavailable. Save before closing the app.
            </p>
          )}
          {message && (
            <p
              className={message.startsWith("Saved") ? "success" : "error"}
              role="status"
            >
              {message}
            </p>
          )}
          {!closed && (
            <div className="save-actions">
              {initial.status === "draft" || initial.status === "inquiry" ? (
                <>
                  <button
                    type="button"
                    className="secondary"
                    disabled={disabled}
                    onClick={() => void submit(initial.status)}
                  >
                    {initial.status === "inquiry"
                      ? "Save inquiry"
                      : "Save draft"}
                  </button>
                  <button
                    type="button"
                    className="primary"
                    disabled={disabled}
                    onClick={() => void submit("confirmed")}
                  >
                    {saving ? "Saving…" : "Confirm order"}
                  </button>
                  {!isNew && (
                    <button
                      type="button"
                      className="text-button danger"
                      disabled={disabled}
                      onClick={() => void submit("cancelled")}
                    >
                      Cancel order
                    </button>
                  )}
                </>
              ) : (
                <button type="submit" className="primary" disabled={disabled}>
                  {saving ? "Saving…" : "Save changes"}
                </button>
              )}
            </div>
          )}
        </div>
      </form>
    </div>
  );
}
