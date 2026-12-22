"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ownerSession, serverClient, configured } from "@/lib/supabase";
import { orderSchema } from "@/lib/domain";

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
