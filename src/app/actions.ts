"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ownerSession, serverClient, configured } from "@/lib/supabase";
import { localDate, orderSchema } from "@/lib/domain";
import { paymentInputSchema } from "@/lib/payments";
import { z } from "zod";

export async function login(_: string, form: FormData): Promise<string> {
  if (!configured())
    return "Connect a Supabase project using .env.local first.";
  const email = String(form.get("email") ?? "").trim();
  const password = String(form.get("password") ?? "");
  if (!email || !password) return "Enter your email and password.";
  const client = await serverClient();
  const { data, error } = await client.auth.signInWithPassword({
    email,
    password,
  });
  if (error || !data.user)
    return "Could not sign in. Check your email and password.";
  const { data: account } = await client
    .from("owner_account")
    .select("user_id")
    .eq("user_id", data.user.id)
    .maybeSingle();
  if (!account) {
    await client.auth.signOut({ scope: "local" });
    return "This account has no bakery access.";
  }
  redirect("/studio");
}

export async function logout() {
  if (configured()) await (await serverClient()).auth.signOut({ scope: "local" });
  redirect("/login");
}

export async function saveOrder(
  raw: unknown,
): Promise<{ ok: true; revision: number } | { ok: false; error: string }> {
  const session = await ownerSession();
  if (!session)
    return {
      ok: false,
      error: "Your session expired. Sign in again to save your local draft.",
    };
  const parsed = orderSchema.safeParse(raw);
  if (!parsed.success)
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Review the order details.",
    };
  const { data, error } = await session.client.rpc("save_order", {
    payload: parsed.data,
  });
  if (error) {
    if (error.code === "40001")
      return {
        ok: false,
        error:
          "This order was changed elsewhere. Reopen it before saving; your local draft is retained.",
      };
    return {
      ok: false,
      error:
        "Could not save the order. Your local draft is retained. Review the status, date and cake preparation.",
    };
  }
  revalidatePath("/studio");
  revalidatePath("/studio/orders");
  revalidatePath(`/studio/orders/${parsed.data.id}`);
  revalidatePath("/studio/settings");
  return { ok: true, revision: Number(data) };
}

type PaymentResult = { ok: true } | { ok: false; error: string; rejected?: boolean };

function refreshPayments(orderId: string) {
  revalidatePath(`/studio/orders/${orderId}`);
  revalidatePath("/studio/orders");
  revalidatePath("/studio");
}

export async function savePayment(raw: unknown): Promise<PaymentResult> {
  const session = await ownerSession();
  if (!session) return { ok: false, error: "Sign in again to record the payment." };
  const parsed = paymentInputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, rejected: true, error: parsed.error.issues[0]?.message ?? "Review the payment details." };
  if (parsed.data.payment_date > localDate()) {
    return { ok: false, rejected: true, error: "Payment date cannot be in the future." };
  }
  const { error } = await session.client.rpc("record_payment", { payload: parsed.data });
  if (error) {
    if (error.code === "40001") {
      refreshPayments(parsed.data.order_id);
      return {
        ok: false,
        rejected: true,
        error: parsed.data.expected_balance_paise !== null
          ? "The balance changed. Review the current balance before recording payment."
          : "This payment changed elsewhere. Review the current payment history.",
      };
    }
    return {
      ok: false,
      rejected: ["22023", "22003", "22007", "22008", "22P02", "23505", "23514"].includes(error.code),
      error: "Could not confirm payment. Review the payment details and history.",
    };
  }
  refreshPayments(parsed.data.order_id);
  return { ok: true };
}

export async function setCashOnDelivery(raw: unknown): Promise<PaymentResult> {
  const session = await ownerSession();
  if (!session) return { ok: false, error: "Sign in again to update the payment expectation." };
  const parsed = z.object({ order_id: z.uuid(), expected: z.boolean(), expected_revision: z.number().int().nonnegative() }).safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Invalid payment expectation." };
  const { error } = await session.client.rpc("set_cash_on_delivery", {
    oid: parsed.data.order_id,
    expected: parsed.data.expected,
    expected_revision: parsed.data.expected_revision,
  });
  if (error) {
    if (error.code === "40001") refreshPayments(parsed.data.order_id);
    return { ok: false, error: "Could not update payment expectation. Review the current order and try again." };
  }
  refreshPayments(parsed.data.order_id);
  return { ok: true };
}
