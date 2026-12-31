import "server-only";
import { ownerSession } from "@/lib/supabase";
import type { Task } from "@/lib/tasks";

export async function getTasks({ incompleteOnly = false } = {}): Promise<Task[]> {
  const session = await ownerSession();

  if (!session)
    throw new Error("Owner access required.");

  const query = session.client
    .from("tasks")
    .select("*")
    .order("is_important", { ascending: false })
    .order("due_date", {
      ascending: true,
      nullsFirst: false,
    })
    .order("created_at", { ascending: false });

  if (incompleteOnly) query.is("completed_at", null);
  const { data, error } = await query;
  if (error)
    throw new Error("Could not retrieve tasks.");

  return data ?? [];
}
