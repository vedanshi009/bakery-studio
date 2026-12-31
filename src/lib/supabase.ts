import "server-only";
import { cache } from "react";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

export function configured() {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  );
}

export async function serverClient() {
  if (!configured())
    throw new Error("Supabase is not configured. See README.md.");
  const jar = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll: () => jar.getAll(),
        setAll: (values) => {
          try {
            values.forEach(({ name, value, options }) =>
              jar.set(name, value, options),
            );
          } catch {
            /* Server Components rely on the proxy to refresh cookies. */
          }
        },
      },
    },
  );
}

// Share verification and the cookie-bound client only within this React render.
export const ownerSession = cache(async function ownerSession() {
  if (!configured()) return null;
  const client = await serverClient();
  const {
    data: { user },
    error,
  } = await client.auth.getUser();
  if (error || !user) return null;
  const { data: account, error: accountError } = await client
    .from("owner_account")
    .select("user_id")
    .eq("user_id", user.id)
    .maybeSingle();
  if (accountError || !account) return null;
  return { client, user };
});

export async function requireOwner() {
  const session = await ownerSession();
  if (!session) redirect("/login");
  return session;
}
