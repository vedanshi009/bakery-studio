"use client";

import { useEffect, useRef, useState } from "react";
import { savePayment, setCashOnDelivery } from "@/app/actions";
import { localDate, TIME_ZONE } from "@/lib/domain";
import {
  collectionStatusLabels,
  formatPaymentAmount,
  MAX_PAYMENT_PAISE,
  parsePaymentAmount,
  paymentMethodLabels,
  paymentMethods,
  paymentStatusLabels,
  paymentInputSchema,
  type Payment,
  type PaymentInput,
  type PaymentMethod,
  type PaymentSummary,
} from "@/lib/payments";
import { paymentAttemptKey, readPaymentAttempts } from "@/lib/payment-recovery";

type Draft = {
  amount: string;
  expectedBalance: number | null;
  method: PaymentMethod | "";
  date: string;
  supersedesId: string | null;
  reason: string;
};

function newDraft(): Draft {
  return {
    amount: "",
    expectedBalance: null,
    method: "",
    date: localDate(),
    supersedesId: null,
    reason: "",
  };
}

export default function PaymentPanel({
  ownerId,
  summary,
  history,
  paymentRevision,
}: {
  ownerId: string;
  summary: PaymentSummary;
  history: Payment[];
  paymentRevision: number;
}) {
  const [formOpen, setFormOpen] = useState(false);
  const [draft, setDraft] = useState(newDraft);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState<PaymentInput[]>([]);
  const [recoveryLoaded, setRecoveryLoaded] = useState(false);
  const [storageUnavailable, setStorageUnavailable] = useState(false);
  const inFlight = useRef(false);
  const amountInput = useRef<HTMLInputElement>(null);
  const localAttempts = useRef(new Map<string, PaymentInput>());
  const superseded = new Set(history.map((payment) => payment.supersedes_id));
  const balance = summary.balance_paise;

  useEffect(() => {
    const confirmed = new Set(history.map((payment) => payment.id));
    function reconcile() {
      for (const id of confirmed) localAttempts.current.delete(id);
      let saved: PaymentInput[] = [];
      try {
        saved = readPaymentAttempts(localStorage, ownerId, summary.order_id, confirmed);
      } catch {
        setStorageUnavailable(true);
      }
      const attempts = new Map(saved.map((attempt) => [attempt.id, attempt]));
      for (const [id, attempt] of localAttempts.current) attempts.set(id, attempt);
      setPending([...attempts.values()]);
      setRecoveryLoaded(true);
    }
    reconcile();
    window.addEventListener("storage", reconcile);
    return () => window.removeEventListener("storage", reconcile);
  }, [history, ownerId, summary.order_id]);

  function change(patch: Partial<Draft>) {
    setDraft((current) => ({ ...current, ...patch }));
    setMessage("");
  }

  function correct(payment: Payment) {
    setFormOpen(true);
    setDraft({
      ...newDraft(),
      amount: String(payment.amount_paise / 100),
      method: payment.method ?? "",
      date: payment.payment_date,
      supersedesId: payment.id,
    });
    setMessage("");
    amountInput.current?.focus();
  }

  async function sendAttempt(attempt: PaymentInput) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setMessage("");
    localAttempts.current.set(attempt.id, attempt);
    setPending((current) => [...current.filter((item) => item.id !== attempt.id), attempt]);
    const key = paymentAttemptKey(ownerId, summary.order_id, attempt.id);
    try {
      localStorage.setItem(key, JSON.stringify(attempt));
    } catch {
      setStorageUnavailable(true);
    }
    try {
      const result = await savePayment(attempt);
      if (result.ok || result.rejected) {
        localAttempts.current.delete(attempt.id);
        setPending((current) => current.filter((item) => item.id !== attempt.id));
        try { localStorage.removeItem(key); } catch { setStorageUnavailable(true); }
      }
      if (result.ok) {
        setDraft(newDraft());
        setMessage(attempt.supersedes_id ? "Payment corrected." : "Payment recorded.");
      } else {
        if (result.rejected && (attempt.supersedes_id || attempt.expected_balance_paise !== null)) setDraft(newDraft());
        setMessage(result.rejected ? result.error : `${result.error} Retry the pending payment before entering another receipt.`);
      }
    } catch {
      setMessage("Connection interrupted. Retry the pending payment to confirm it without creating a duplicate.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || !recoveryLoaded || pending.length) return;
    try {
      const saved = readPaymentAttempts(localStorage, ownerId, summary.order_id, new Set(history.map((payment) => payment.id)));
      if (saved.length) {
        setPending(saved);
        setMessage("Confirm the pending payment before entering another receipt.");
        return;
      }
    } catch { setStorageUnavailable(true); }
    const amount = parsePaymentAmount(draft.amount);
    if (amount === null || (!draft.supersedesId && amount === 0)) {
      setMessage("Enter a valid payment amount in rupees, with up to two decimals.");
      return;
    }
    const parsed = paymentInputSchema.safeParse({
      id: crypto.randomUUID(),
      order_id: summary.order_id,
      amount_paise: amount,
      expected_balance_paise: draft.expectedBalance,
      method: draft.method || null,
      payment_date: draft.date,
      supersedes_id: draft.supersedesId,
      correction_reason: draft.supersedesId ? draft.reason.trim() : null,
    });
    if (!parsed.success) {
      setMessage(parsed.error.issues[0]?.message ?? "Review the payment details.");
      return;
    }
    await sendAttempt(parsed.data);
  }

  async function updateExpectation(expected: boolean) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setMessage("");
    try {
      const result = await setCashOnDelivery({ order_id: summary.order_id, expected, expected_revision: paymentRevision });
      setMessage(result.ok ? "Payment expectation saved." : result.error);
    } catch {
      setMessage("Could not update payment expectation. Try again.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const cancelled = summary.order_status === "cancelled";
  return (
    <section className="panel fields payment-workspace" id="payments" aria-labelledby="payment-heading">
      <h2 id="payment-heading">Payments</h2>
      <p className="muted">Based on saved order prices.</p>
      <div className="payment-hero">
        <div className="payment-hero-top">
          <div><span>{cancelled ? "Cancelled order" : "Outstanding balance"}</span>
          <strong className="payment-balance">{cancelled ? "Not due" : balance === null ? "Price pending" : formatPaymentAmount(balance)}</strong></div>
          {!cancelled && summary.total_paise !== null && summary.total_paise > 0 && (() => {
            const percent = Math.max(0, Math.min(100, Math.round(summary.paid_paise / summary.total_paise * 100)));
            return <svg className="payment-ring" viewBox="0 0 64 64" role="img" aria-label={`${percent}% paid`}>
              <circle cx="32" cy="32" r="26" fill="none" stroke="var(--line)" strokeWidth="5" />
              <circle cx="32" cy="32" r="26" fill="none" stroke="var(--green)" strokeWidth="5" pathLength="100" strokeDasharray={`${percent} 100`} strokeLinecap="round" transform="rotate(-90 32 32)" />
              <text x="32" y="36" textAnchor="middle" fontSize="13" fill="var(--green)">{percent}%</text>
            </svg>;
          })()}
        </div>
        <div className="payment-metrics"><div><span>Order total</span><strong>{formatPaymentAmount(summary.total_paise)}</strong></div><div><span>Received</span><strong>{formatPaymentAmount(summary.paid_paise)}</strong></div></div>
        <button type="button" className="primary" disabled={busy} aria-expanded={formOpen} onClick={() => setFormOpen(v => !v)}>{formOpen ? "Hide payment form" : "+ Record payment"}</button>
      </div>
      {cancelled && <p className="notice">Recorded receipts are preserved. Cancellation does not issue or record a refund. This order is excluded from outstanding totals.</p>}
      {Boolean(summary.credit_paise) && (
        <div className="row spread">
          <span>Overpayment / credit</span>
          <strong>{formatPaymentAmount(summary.credit_paise)}</strong>
        </div>
      )}
      <p>
        <strong>{paymentStatusLabels[summary.payment_status]}</strong> · {collectionStatusLabels[summary.collection_status]}
      </p>
      {!cancelled && summary.fulfillment === "delivery" && (
        <label className="check-row">
          <input
            type="checkbox"
            checked={summary.cash_on_delivery}
            disabled={busy}
            onChange={(event) => void updateExpectation(event.target.checked)}
          />
          <span>Payment expected on delivery</span>
        </label>
      )}

      {storageUnavailable && (
        <p className="notice" role="alert">Payment recovery storage is unavailable. Keep this page open until the receipt is confirmed.</p>
      )}
      {pending.map((attempt) => (
        <section className="notice fields" key={attempt.id}>
          <strong>Pending payment confirmation</strong>
          <p>{formatPaymentAmount(attempt.amount_paise)} · {attempt.payment_date} · {attempt.method ? paymentMethodLabels[attempt.method] : "Method unspecified"}</p>
          {attempt.correction_reason && <p>Correction: {attempt.correction_reason}</p>}
          <button type="button" className="secondary" disabled={busy} onClick={() => void sendAttempt(attempt)}>
            Retry pending payment
          </button>
        </section>
      ))}
      <form className="fields" onSubmit={submit} hidden={!formOpen}>
        <h3>{draft.supersedesId ? "Correct receipt" : "Record payment"}</h3>
        {draft.supersedesId && (
          <p className="muted">
            Enter the corrected amount, method and date. Use zero to void this receipt. The original remains in history.
          </p>
        )}
        <fieldset className="fields" disabled={busy || !recoveryLoaded || pending.length > 0}>
          <label>
            Payment amount (₹)
            <input
              ref={amountInput}
              type="number"
              inputMode="decimal"
              step="0.01"
              min={draft.supersedesId ? 0 : 0.01}
              max={MAX_PAYMENT_PAISE / 100}
              required
              value={draft.amount}
              onChange={(event) => change({ amount: event.target.value, expectedBalance: null })}
            />
          </label>
          {!cancelled && !draft.supersedesId && balance !== null && balance > 0 && (
            <button
              type="button"
              className="secondary"
              onClick={() => change({ amount: String(balance / 100), expectedBalance: balance })}
            >
              Use full balance ({formatPaymentAmount(balance)})
            </button>
          )}
          <label>
            Payment method (optional)
            <select
              value={draft.method}
              onChange={(event) => change({ method: event.target.value as Draft["method"] })}
            >
              <option value="">Not specified</option>
              {paymentMethods.map((method) => (
                <option key={method} value={method}>{paymentMethodLabels[method]}</option>
              ))}
            </select>
          </label>
          <label>
            Payment date
            <input
              type="date"
              required
              max={localDate()}
              value={draft.date}
              onChange={(event) => change({ date: event.target.value })}
            />
          </label>
          {draft.supersedesId && (
            <label>
              Correction reason
              <textarea
                required
                maxLength={500}
                rows={2}
                value={draft.reason}
                onChange={(event) => change({ reason: event.target.value })}
              />
            </label>
          )}
          <div className="row wrap">
            <button type="submit" className="primary">
              {busy ? "Saving…" : draft.supersedesId ? "Save correction" : "Record payment"}
            </button>
            {draft.supersedesId && (
              <button type="button" className="secondary" onClick={() => setDraft(newDraft())}>
                Cancel correction
              </button>
            )}
          </div>
        </fieldset>
      </form>
      {message && <p role="status">{message}</p>}

      <details className="payment-history"><summary>Payment history · {history.length} receipts</summary>
      {!history.length ? (
        <p className="muted">No payments recorded.</p>
      ) : (
        <ul className="fields" aria-label="Payment history">
          {history.map((payment) => (
            <li className="panel fields" key={payment.id}>
              <div className="row spread wrap">
                <strong>{formatPaymentAmount(payment.amount_paise)}</strong>
                <span>
                  {superseded.has(payment.id)
                    ? "Superseded"
                    : payment.amount_paise === 0 ? "Voided" : "Current receipt"}
                </span>
              </div>
              <p>
                {payment.payment_date} · {payment.method ? paymentMethodLabels[payment.method] : "Method unspecified"}
              </p>
              <p className="muted">
                Recorded {new Intl.DateTimeFormat("en-IN", {
                  dateStyle: "medium",
                  timeStyle: "short",
                  timeZone: TIME_ZONE,
                }).format(new Date(payment.recorded_at))}
              </p>
              {payment.correction_reason && <p>Correction: {payment.correction_reason}</p>}
              {!superseded.has(payment.id) && (
                <button type="button" className="secondary" disabled={busy || !recoveryLoaded || pending.length > 0} onClick={() => correct(payment)}>
                  Correct receipt
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      </details>
    </section>
  );
}
