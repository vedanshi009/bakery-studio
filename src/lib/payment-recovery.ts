import { paymentInputSchema, type PaymentInput } from "./payments";

export function paymentAttemptKey(ownerId: string, orderId: string, requestId: string) {
  return `bakery-draft:${ownerId}:payment:${orderId}:${requestId}`;
}

// Each attempt has its own key, so two tabs cannot overwrite one another's
// pending receipt. Confirmed IDs include superseded versions and voids.
export function readPaymentAttempts(
  storage: Pick<Storage, "length" | "key" | "getItem" | "removeItem">,
  ownerId: string,
  orderId: string,
  confirmedIds: ReadonlySet<string>,
): PaymentInput[] {
  const prefix = paymentAttemptKey(ownerId, orderId, "");
  const attempts: PaymentInput[] = [];
  const confirmedKeys: string[] = [];
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    if (!key?.startsWith(prefix)) continue;
    const raw = storage.getItem(key);
    if (!raw) continue;
    try {
      const parsed = paymentInputSchema.safeParse(JSON.parse(raw));
      if (!parsed.success || parsed.data.order_id !== orderId || key !== paymentAttemptKey(ownerId, orderId, parsed.data.id)) continue;
      if (confirmedIds.has(parsed.data.id)) confirmedKeys.push(key);
      else attempts.push(parsed.data);
    } catch {
      // A malformed local draft cannot be safely submitted as a receipt.
    }
  }
  for (const key of confirmedKeys) storage.removeItem(key);
  return attempts;
}
