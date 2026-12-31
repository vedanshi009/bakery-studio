"use client";
import { invalidateStudio } from "./studio-data";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { saveOrder } from "@/app/actions";
import { changeOrderStatus } from "@/app/order-status-actions";
import type { VoiceOrderReview } from "@/lib/voice-drafts";
import {
  displayStatus,
  isActive,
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
  phone: null,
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
            (normalized && (c.phone ?? "").replace(/[^0-9]/g, "").includes(normalized)),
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
            {customer.phone && <p className="muted">{customer.phone}</p>}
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
                  {c.phone && <span>{c.phone}</span>}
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
            Phone (optional)
            <input
              type="tel"
              value={customer.phone ?? ""}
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
  voiceReview = false,
  initiallyExpanded = false,
}: {
  cake: Cake;
  index: number;
  disabled: boolean;
  onChange: (cake: Cake) => void;
  onRemove: () => void;
  canRemove: boolean;
  voiceReview?: boolean;
  initiallyExpanded?: boolean;
}) {
  const [expanded, setExpanded] = useState(initiallyExpanded || voiceReview || !cake.flavour || cake.weight_kg === null || cake.price_paise === null || cake.requirements.some(r => !r.done));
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
        <button type="button" className="cake-summary-toggle" aria-expanded={expanded} onClick={() => setExpanded(v => !v)}>
          <span className="cake-summary-main"><span className="cake-summary-icon" aria-hidden="true">🍰</span><span className="cake-summary-copy"><strong>Cake {index + 1} · {cake.flavour || "Flavour pending"}</strong><small>{cake.weight_kg === null ? "Weight pending" : `${cake.weight_kg} kg`} · {formatPrice(cake.price_paise)}{cake.requirements.length > 0 && ` · ${cake.requirements.filter(r => r.done).length}/${cake.requirements.length} checks`}</small>{cake.design && <small>{cake.design}</small>}</span></span><span className="cake-summary-chevron" aria-hidden="true">{expanded ? "⌃" : "⌄"}</span>
        </button>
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
      <div className="fields cake-details" hidden={!expanded}>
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
        {voiceReview && (
          <>
            <label>
              Pricing category (optional)
              <select value={cake.tier ?? ""} onChange={e => update({ tier: (e.target.value || null) as Cake["tier"] })} disabled={disabled}>
                <option value="">Not specified</option>
                <option value="simple">Simple</option>
                <option value="standard">Standard</option>
                <option value="special">Special</option>
              </select>
            </label>
            <label>
              Base price (₹, optional)
              <input type="number" min="0" step="0.01" max="1000000" value={rupees(cake.base_price_paise)}
                onChange={e => update({ base_price_paise: toPaise(e.target.value) })} disabled={disabled} placeholder="Not specified" />
            </label>
          </>
        )}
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
              {voiceReview && (
                <label>
                  Requirement note (optional)
                  <input value={requirement.note} maxLength={1000} disabled={disabled}
                    onChange={e => updateRequirement(requirement.id, { note: e.target.value })} />
                </label>
              )}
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
  voiceReview,
  onVoiceSaved,
  onVoiceSavingChange,
}: {
  initial: Order;
  customers: Customer[];
  ownerId: string;
  isNew: boolean;
  voiceReview?: Pick<VoiceOrderReview, "fulfillmentUnspecified" | "feeUnspecified">;
  onVoiceSaved?: (order: Order) => void;
  onVoiceSavingChange?: (busy: boolean) => void;
}) {
  const router = useRouter();
  const [order, setOrder] = useState(initial);
  const [fulfillmentUnspecified, setFulfillmentUnspecified] = useState(voiceReview?.fulfillmentUnspecified ?? false);
  const [feeUnspecified, setFeeUnspecified] = useState(voiceReview?.feeUnspecified ?? false);
  const voiceMode = Boolean(voiceReview);
  const deliveryPending = voiceMode && (fulfillmentUnspecified || (order.fulfillment === "delivery" && feeUnspecified));
  const [recover, setRecover] = useState<StoredDraft | null>(null);
  const [draftLoaded, setDraftLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState("");
  const [storageFailed, setStorageFailed] = useState(false);
  const inFlight = useRef(false);
  const key = `bakery-draft:${ownerId}:${isNew ? "new" : initial.id}`;
  const closed =
    initial.status === "completed" || initial.status === "cancelled";
  const disabled = saving || closed || Boolean(recover);
  const recoveryRequestId = isNew ? null : initial.request_id;
  useEffect(() => {
    if (voiceMode) return;
    // Browser storage is read only after hydration; the server never receives a local draft.
    const stored = readDraft(key);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDraftLoaded(true);
    if (stored && !closed) {
      if (!isNew && stored.order.request_id === recoveryRequestId) {
        try {
          localStorage.removeItem(key);
        } catch {
          /* Recovery cannot clear browser storage. */
        }
        return;
      }
      setRecover(stored);
    }
  }, [key, closed, isNew, recoveryRequestId, voiceMode]);
  function persist(next: Order) {
    if (voiceMode) return; // Voice items remain separate, in memory until explicitly saved.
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
    if (voiceMode) return;
    try {
      localStorage.removeItem(key);
    } catch {
      setStorageFailed(true);
    }
    setRecover(null);
  }
  async function submit(status: Status) {
    if (inFlight.current || disabled || awaitingStatus || statusRefresh) return;
    if (status !== initial.status && status !== "confirmed") return;
    if (voiceMode && deliveryPending) {
      setMessage(fulfillmentUnspecified
        ? "Choose pickup or delivery before saving."
        : "Enter the delivery charge, or 0 for free delivery.");
      return;
    }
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
    onVoiceSavingChange?.(true);
    setMessage("");
    setOrder(next);
    persist(next);
    try {
      const result = await saveOrder(parsed.data);
      if (!result.ok) {
        setMessage(result.error);
        return;
      }
      invalidateStudio("orders");
      discard();
      setDirty(false);
      setOrder({ ...next, revision: result.revision });
      setMessage("Saved to the bakery.");
      if (voiceMode) {
        onVoiceSaved?.({ ...next, revision: result.revision });
        return;
      }
      if (isNew) router.replace(`/studio/orders/${next.id}`);

    } catch {
      setMessage(
        voiceMode ? "Connection interrupted. This review item is retained. Retry saving." : "Connection interrupted. Your local draft is retained. Retry saving.",
      );
    } finally {
      inFlight.current = false;
      setSaving(false);
      onVoiceSavingChange?.(false);
    }
  }
  const [statusMessage, setStatusMessage] = useState("");
  const statusAttempt = useRef<{ target: "completed" | "cancelled" | "confirmed"; requestId: string } | null>(null);
  const [pendingTarget, setPendingTarget] = useState<"completed" | "cancelled" | "confirmed" | null>(null);
  const awaitingStatus = pendingTarget !== null;
  const [statusRefresh, setStatusRefresh] = useState(false);
  async function updateStatus(target: "completed" | "cancelled" | "confirmed") {
    if (inFlight.current || dirty || recover || statusRefresh || !draftLoaded) return;
    // A retry after an uncertain response must reuse the exact same request.
    const prior = statusAttempt.current;
    if (prior && prior.target !== target) return;
    if (!prior && target === "cancelled" &&
        !window.confirm("Cancel this order? Reminders stop. Any payments already recorded stay in the ledger. No refund is recorded.")) return;
    const attempt = prior ?? { target, requestId: crypto.randomUUID() };
    statusAttempt.current = attempt;
    inFlight.current = true;
    setSaving(true);
    setPendingTarget(target);
    setStatusMessage("");
    try {
      const result = await changeOrderStatus({ orderId: initial.id, revision: initial.revision, target, requestId: attempt.requestId });
      if (!result.ok) {
        setStatusMessage(result.error);
        if (result.rejected) {
          statusAttempt.current = null;
          setPendingTarget(null);
          setStatusRefresh(true);
        }
        return;
      }
      statusAttempt.current = null;
      setPendingTarget(null);
      setStatusRefresh(true);
      setStatusMessage("Status saved. Refreshing…");
      invalidateStudio("orders");
    } catch {
      setStatusMessage("Connection interrupted. Retry the same action or reload to check the order.");
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }
  const [showSavedEditor, setShowSavedEditor] = useState(false);
  const compactSaved = !isNew && !voiceMode;
  const stale =
    recover && !isNew && recover.order.revision !== initial.revision;
  return (
    <div className={voiceMode ? "editor voice-item-editor" : "editor"}>
      {!voiceMode && isNew && <div className="page-heading">
        <Link href="/studio/orders" className="back-link">
          ← Orders
        </Link>
        <h1>New order</h1>
        <p className="muted">{dirty ? "Unsaved local draft" : "Add cakes and the details that matter."}</p>
      </div>}
      {!isNew && !voiceMode && (
        <section className="panel fields order-lifecycle" aria-label="Order fulfillment">
          <div className="row spread wrap"><strong>{initial.status === "completed" ? "Order completed" : initial.status === "cancelled" ? "Order cancelled" : displayStatus(initial.status)}</strong>
            <div className="row wrap order-lifecycle-actions">
              {isActive(initial.status) && <button type="button" className="primary" disabled={!draftLoaded || saving || dirty || Boolean(recover) || statusRefresh || (awaitingStatus && pendingTarget !== "completed")} onClick={() => void updateStatus("completed")}>{awaitingStatus && pendingTarget === "completed" ? "Retry Done" : "✓ Mark done"}</button>}
              {!closed && <button type="button" className="text-button danger" disabled={!draftLoaded || saving || dirty || Boolean(recover) || statusRefresh || (awaitingStatus && pendingTarget !== "cancelled")} onClick={() => void updateStatus("cancelled")}>{awaitingStatus && pendingTarget === "cancelled" ? "Retry cancellation" : "Cancel order"}</button>}
              {initial.status === "completed" && <button type="button" className="secondary" disabled={!draftLoaded || saving || statusRefresh} onClick={() => void updateStatus("confirmed")}>{awaitingStatus ? "Retry undo" : "Undo done"}</button>}
            </div>
          </div>
          {initial.status === "completed" ? <p className="muted">Payments are tracked separately. Undo restores the order and its reminder.</p> : initial.status === "cancelled" ? <p className="muted">Reminders stopped. Payment history is preserved.</p> : isActive(initial.status) ? <p className="muted">Mark done after the cake is handed over.</p> : null}
          {(dirty || recover) && <p className="muted">Save or discard your edits before changing the order status.</p>}
          {statusMessage && <p role="status">{statusMessage}</p>}
          {(awaitingStatus || statusRefresh) && <button type="button" className="text-button" disabled={saving} onClick={() => window.location.reload()}>Reload saved order</button>}
        </section>
      )}
      {!isNew && dirty && <div className="row spread wrap"><p className="muted">Unsaved local draft</p><button type="button" className="text-button" disabled={saving || awaitingStatus || statusRefresh} onClick={() => {
        if (!window.confirm("Discard unsaved edits to this order?")) return;
        discard();
        setOrder(initial);
        setDirty(false);
        setMessage("");
      }}>Discard edits</button></div>}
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
      {compactSaved && <button type="button" className="secondary" aria-expanded={showSavedEditor || Boolean(recover) || dirty} aria-controls="saved-order-form" onClick={() => setShowSavedEditor(v => !v)} disabled={Boolean(recover) || dirty || saving || awaitingStatus || statusRefresh}>{showSavedEditor || recover || dirty ? "Editing order details" : closed ? "View full order details" : "Edit order"}</button>}
      <form
        id={compactSaved ? "saved-order-form" : undefined}
        hidden={compactSaved && !showSavedEditor && !recover && !dirty}
        onSubmit={(e) => {
          e.preventDefault();
          if (!voiceMode) void submit(initial.status);
        }}
        className="fields editor-form"
      >
        <fieldset disabled={disabled || awaitingStatus || statusRefresh} className="editor-fieldset">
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
              {voiceMode ? (
                <label>
                  Requested date (optional)
                  <input type="date" value={order.requested_date ?? ""} onChange={e => change({ requested_date: e.target.value || null })} />
                </label>
              ) : order.requested_date && (
                <p className="muted">Customer requested {order.requested_date}</p>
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
                  <option value="other">{voiceMode ? "Other / not specified" : "Other"}</option>
                  <option value="website">Website</option>
                </select>
              </label>
              <div className="segmented" aria-label="Fulfillment method">
                {(["pickup", "delivery"] as const).map((method) => (
                  <button
                    type="button"
                    key={method}
                    className={!fulfillmentUnspecified && order.fulfillment === method ? "selected" : ""}
                    aria-pressed={!fulfillmentUnspecified && order.fulfillment === method}
                    onClick={() => {
                      if (voiceMode) {
                        // An explicit pickup selection clears any delivery charge.
                        // Switching to delivery never inserts an invented price.
                        if (method === "pickup") {
                          change({ fulfillment: method, delivery_fee_paise: 0 });
                          setFeeUnspecified(true);
                        } else {
                          const preserve = fulfillmentUnspecified || order.fulfillment === "delivery";
                          if (!preserve) setFeeUnspecified(true);
                          change({ fulfillment: method, delivery_fee_paise: preserve ? order.delivery_fee_paise : 0 });
                        }
                        setFulfillmentUnspecified(false);
                      } else {
                        change({
                          fulfillment: method,
                          delivery_fee_paise: method === "delivery" ? order.fulfillment === "delivery" ? order.delivery_fee_paise : DELIVERY_FEE : 0,
                        });
                      }
                    }}
                  >
                    {method === "pickup" ? "Pickup" : "Delivery"}
                  </button>
                ))}
              </div>
              {voiceMode && fulfillmentUnspecified && <p className="muted">Fulfillment not specified. Select pickup or delivery.</p>}
              {!fulfillmentUnspecified && order.fulfillment === "delivery" && (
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
                      value={voiceMode && feeUnspecified ? "" : rupees(order.delivery_fee_paise)}
                      placeholder={voiceMode ? "Enter charge or 0" : undefined}
                      onChange={(e) => {
                        if (voiceMode) setFeeUnspecified(e.target.value === "");
                        change({ delivery_fee_paise: toPaise(e.target.value) ?? 0 });
                      }}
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
                voiceReview={voiceMode}
                initiallyExpanded={isNew}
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
                <strong>{deliveryPending ? "Not specified" : formatPrice(order.delivery_fee_paise)}</strong>
              </div>
              <div className="row spread total-line">
                <h2>Order total</h2>
                <strong>{deliveryPending ? "Pending" : formatPrice(orderTotal(order))}</strong>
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
            {order.transcript && (
              <details className="panel"><summary>Voice excerpt</summary><p className="transcript">{order.transcript}</p></details>
            )}
          </div>
        </fieldset>
        <div className={voiceMode ? "save-footer voice-save-footer" : "save-footer"}>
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
                    disabled={disabled || awaitingStatus || statusRefresh}
                    onClick={() => void submit(initial.status)}
                  >
                    {initial.status === "inquiry"
                      ? "Save inquiry"
                      : "Save draft"}
                  </button>
                  <button
                    type="button"
                    className="primary"
                    disabled={disabled || awaitingStatus || statusRefresh}
                    onClick={() => void submit("confirmed")}
                  >
                    {saving ? "Saving…" : "Confirm order"}
                  </button>
                </>
              ) : (
                <button type="submit" className="primary" disabled={disabled || awaitingStatus || statusRefresh}>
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
