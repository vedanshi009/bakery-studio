"use client";
import { invalidateStudio } from "./studio-data";

import { useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import OrderEditor from "@/components/order-editor";
import TaskFields, { type TaskDraft } from "@/components/task-fields";
import { createTask } from "@/app/task-actions";
import type { Customer, Order } from "@/lib/domain";
import type { ExtractionProposal } from "@/lib/extraction";
import type { TaskInput } from "@/lib/tasks";
import { taskSchema } from "@/lib/tasks";
import { orderFromVoice, taskFromVoice, type VoiceOrderReview } from "@/lib/voice-drafts";

type ReviewItem =
  | { kind: "order"; proposal: ExtractionProposal; review: VoiceOrderReview }
  | { kind: "task"; proposal: ExtractionProposal; initial: TaskInput };

function TaskReview({ initial, onSaved, onBusy }: {
  initial: TaskInput;
  onSaved: (task: TaskInput) => void;
  onBusy: (busy: boolean) => void;
}) {
  const [draft, setDraft] = useState<TaskDraft>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (inFlight.current) return;
    const parsed = taskSchema.safeParse({ ...draft, id: initial.id });
    if (!parsed.success) { setError("Enter a valid task title and details."); return; }
    inFlight.current = true;
    setBusy(true);
    onBusy(true);
    setError("");
    try {
      const result = await createTask(parsed.data);
      if (!result.ok) { setError(result.error); return; }
      invalidateStudio("tasks");
      onSaved(parsed.data);
    } catch {
      setError("Could not confirm the save. This review item is retained. Check your tasks before retrying.");
    } finally {
      inFlight.current = false;
      setBusy(false);
      onBusy(false);
    }
  }
  return (
    <form onSubmit={save} className="fields panel">
      <TaskFields draft={draft} onChange={setDraft} disabled={busy} />
      {error && <p role="alert" className="error">{error}</p>}
      <button type="submit" className="primary" disabled={busy}>{busy ? "Saving…" : "Add task"}</button>
    </form>
  );
}

type Resolution = { status: "saved" | "discarded"; title: string; href?: string };

function ReviewCard({ item, index, customers, ownerId, onResolved }: {
  item: ReviewItem; index: number; customers: Customer[]; ownerId: string;
  onResolved: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [resolution, setResolution] = useState<Resolution | null>(null);
  const resolved = useRef(false);
  const [expanded, setExpanded] = useState(index === 0);
  const title = item.kind === "order"
    ? item.review.initial.customer?.name || "Customer not specified"
    : item.initial.title || "Task title not specified";
  function resolve(next: Resolution) {
    if (resolved.current) return;
    resolved.current = true;
    setResolution(next);
    onResolved();
  }
  if (resolution) return (
    <article className="panel">
      <div className="row spread wrap">
        <strong>{resolution.title}</strong>
        <span className={resolution.status === "saved" ? "success" : "muted"}>{resolution.status === "saved" ? "Saved" : "Discarded"}</span>
      </div>
      {resolution.href && <Link href={resolution.href} className="text-button" target="_blank" rel="noopener">View saved item</Link>}
    </article>
  );
  return (
    <article className="voice-review-card panel">
      <button className="voice-review-toggle row spread" type="button" aria-expanded={expanded}
        onClick={() => setExpanded(value => !value)}>
        <span><span className="muted">{item.kind === "order" ? "Order" : "Task"} {index + 1}</span><strong>{title}</strong></span>
        <span aria-hidden="true">{expanded ? "−" : "+"}</span>
      </button>
      <div hidden={!expanded} className="voice-review-fields">
        {item.proposal.ambiguities.length > 0 && (
          <div className="notice">
            <strong>Needs confirmation</strong>
            <ul>{item.proposal.ambiguities.map((issue, i) => <li key={i}>{issue.reason}</li>)}</ul>
          </div>
        )}
        {item.proposal.transcript ? (
          <details>
            <summary>Spoken details for this item</summary>
            <p dir="auto">{item.proposal.transcript}</p>
          </details>
        ) : (
          <p className="muted">No separate spoken excerpt. Check this item against What we heard above.</p>
        )}
        {item.kind === "order" ? (
          <>
            {item.review.initial.customer && <p className="muted">If this is a returning customer, use the existing customer search instead of adding a duplicate.</p>}
            <OrderEditor initial={item.review.initial} customers={customers} ownerId={ownerId} isNew
              voiceReview={item.review} onVoiceSavingChange={setBusy}
              onVoiceSaved={(order: Order) => resolve({
                status: "saved", title: order.customer?.name || "Order draft", href: `/studio/orders/${order.id}`,
              })} />
          </>
        ) : (
          <TaskReview initial={item.initial} onBusy={setBusy}
            onSaved={task => resolve({ status: "saved", title: task.title, href: "/studio/tasks" })} />
        )}
        <button type="button" className="text-button danger" disabled={busy}
          onClick={() => {
            if (!window.confirm("Discard this unsaved review item?")) return;
            resolve({ status: "discarded", title });
          }}>Discard item</button>
      </div>
    </article>
  );
}

export default function VoiceReview({ proposals, customers, ownerId, onResolved }: {
  proposals: ExtractionProposal[]; customers: Customer[]; ownerId: string; onResolved: () => void;
}) {
  // IDs are created once per capture, not on every render or save attempt.
  const [items] = useState<ReviewItem[]>(() => proposals.map(proposal =>
    proposal.kind === "order"
      ? { kind: "order", proposal, review: orderFromVoice(proposal) }
      : { kind: "task", proposal, initial: taskFromVoice(proposal) },
  ));
  return (
    <div className="voice-review-list">
      {items.map((item, index) => (
        <ReviewCard key={item.kind === "order" ? item.review.initial.id : item.initial.id}
          item={item} index={index} customers={customers} ownerId={ownerId} onResolved={onResolved} />
      ))}
    </div>
  );
}
