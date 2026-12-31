import "server-only";
import type { requireOwner } from "@/lib/supabase";
import type { Task } from "@/lib/tasks";

export async function getTasks(session: Awaited<ReturnType<typeof requireOwner>>): Promise<Task[]> {
  const query = session.client
    .from("tasks")
    .select("*")
    .order("is_important", { ascending: false })
    .order("due_date", {
      ascending: true,
      nullsFirst: false,
    })
    .order("created_at", { ascending: false });

  const { data, error } = await query;
  if (error)
    throw new Error("Could not retrieve tasks.");

  return data ?? [];
}
