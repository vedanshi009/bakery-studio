import { newCake, newOrder, type Order } from "./domain";
import type { OrderProposal, TaskProposal } from "./extraction";
import type { TaskInput } from "./tasks";

export type VoiceOrderReview = {
  initial: Order;
  fulfillmentUnspecified: boolean;
  feeUnspecified: boolean;
};

// Stable application IDs, no automatic customer merging or price assumptions.
export function orderFromVoice(proposal: OrderProposal): VoiceOrderReview {
  const p = proposal.order;
  const initial: Order = {
    ...newOrder(),
    customer: p.customer && (p.customer.name || p.customer.phone)
      ? { id: crypto.randomUUID(), name: p.customer.name ?? "", phone: p.customer.phone }
      : null,
    source: p.source ?? "other", // Explicitly labelled Other / not specified in review.
    requested_date: p.requested_date,
    due_date: p.due_date,
    fulfillment_time: p.fulfillment_time,
    occasion: p.occasion ?? "",
    fulfillment: p.fulfillment ?? "pickup", // Internal placeholder; not shown or saved until chosen.
    delivery_address: p.delivery_address ?? "",
    delivery_fee_paise: p.delivery_fee_paise ?? 0,
    transcript: proposal.transcript,
    cakes: p.cakes.length ? p.cakes.map(cake => ({
      ...newCake(),
      flavour: cake.flavour ?? "",
      weight_kg: cake.weight_kg,
      design: cake.design ?? "",
      inscription: cake.inscription ?? "",
      notes: cake.notes ?? "",
      tier: cake.tier,
      base_price_paise: cake.base_price_paise,
      price_paise: cake.price_paise,
      requirements: cake.requirements.map(req => ({
        id: crypto.randomUUID(), label: req.label, type: req.type, note: req.note ?? "", done: false,
      })),
    })) : [newCake()],
  };
  return {
    initial,
    fulfillmentUnspecified: p.fulfillment === null || (p.fulfillment === "pickup" && (p.delivery_fee_paise ?? 0) > 0),
    feeUnspecified: p.delivery_fee_paise === null,
  };
}

export function taskFromVoice(proposal: TaskProposal): TaskInput {
  return {
    id: crypto.randomUUID(),
    title: proposal.task.title ?? "",
    notes: proposal.task.notes ?? "",
    due_date: proposal.task.due_date,
    is_important: proposal.task.is_important ?? false,
  };
}
