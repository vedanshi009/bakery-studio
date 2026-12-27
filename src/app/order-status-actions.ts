"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ownerSession } from "../lib/supabase";

const statusInput = z.object({
  orderId: z.uuid(),
  revision: z.number().int().nonnegative().max(2147483646),
  target: z.enum(["completed", "cancelled", "confirmed"]),
  requestId: z.uuid(),
});

export async function changeOrderStatus(raw: unknown): Promise<
  { ok: true } | { ok: false; error: string; rejected: boolean }
> {
  const session = await ownerSession();
  if (!session) return { ok: false, error: "Sign in again before changing the order.", rejected: true };
  const parsed = statusInput.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Invalid order status request.", rejected: true };
  const { orderId, revision, target, requestId } = parsed.data;
  const { error } = await session.client.rpc("change_order_status", {
    oid: orderId, expected_revision: revision, target_status: target, rid: requestId,
  });
  if (error) {
    if (error.code === "40001") return { ok: false, error: "This order changed elsewhere. Reload and review it before trying again.", rejected: true };
    if (error.code === "22023" || error.code === "42501") return { ok: false, error: "This status change is no longer allowed. Reload the order.", rejected: true };
    return { ok: false, error: "Could not confirm the change. Retry the same action or reload to check the saved status.", rejected: false };
  }
  for (const path of ["/studio", "/studio/orders", "/studio/calendar", "/studio/payments", "/studio/settings", `/studio/orders/${orderId}`]) {
    revalidatePath(path);
  }
  return { ok: true };
}
