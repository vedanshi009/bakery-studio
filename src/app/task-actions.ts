
"use server";

import { revalidatePath } from "next/cache";
import { ownerSession } from "@/lib/supabase";
import { taskSchema } from "@/lib/tasks";
import { z } from "zod";

type TaskResult =
  | { ok: true }
  | { ok: false; error: string };

function refreshTasks() {
  revalidatePath("/studio");
  revalidatePath("/studio/tasks");
}

export async function createTask(
  raw: unknown,
): Promise<TaskResult> {
  const session = await ownerSession();

  if (!session)
    return { ok: false, error: "Please sign in again." };

  const parsed = taskSchema.safeParse(raw);

  if (!parsed.success)
    return { ok: false, error: "Review the task details." };

  const { error } = await session.client
    .from("tasks")
    .insert(parsed.data);

  if (error)
    return {
      ok: false,
      error: "Could not create task. Refresh and check your tasks.",
    };

  refreshTasks();
  return { ok: true };
}

export async function updateTask(
  raw: unknown,
): Promise<TaskResult> {
  const session = await ownerSession();

  if (!session)
    return { ok: false, error: "Please sign in again." };

  const parsed = taskSchema.safeParse(raw);

  if (!parsed.success)
    return { ok: false, error: "Review the task details." };

  const { id, ...fields } = parsed.data;

  const { data, error } = await session.client
    .from("tasks")
    .update(fields)
    .eq("id", id)
    .select("id")
    .maybeSingle();

  if (error || !data)
    return { ok: false, error: "Could not update task." };

  refreshTasks();
  return { ok: true };
}

export async function setTaskCompleted(
  raw: unknown,
): Promise<TaskResult> {
  const session = await ownerSession();

  if (!session)
    return { ok: false, error: "Please sign in again." };

  const parsed = z.object({
    id: z.uuid(),
    completed: z.boolean(),
  }).safeParse(raw);

  if (!parsed.success)
    return { ok: false, error: "Invalid task." };

  const { id, completed } = parsed.data;

  const query = session.client
    .from("tasks")
    .update({
      completed_at: completed
        ? new Date().toISOString()
        : null,
    })
    .eq("id", id);

  // Preserve the original completion time on repeated requests.
  const { error } = await (
    completed
      ? query.is("completed_at", null)
      : query.not("completed_at", "is", null)
  );

  if (error)
    return { ok: false, error: "Could not update task." };

  refreshTasks();
  return { ok: true };
}

export async function deleteTask(
  raw: unknown,
): Promise<TaskResult> {
  const session = await ownerSession();

  if (!session)
    return { ok: false, error: "Please sign in again." };

  const parsed = z.uuid().safeParse(raw);

  if (!parsed.success)
    return { ok: false, error: "Invalid task ID." };

  const { error } = await session.client
    .from("tasks")
    .delete()
    .eq("id", parsed.data);

  if (error)
    return { ok: false, error: "Could not delete task." };

  refreshTasks();
  return { ok: true };
}
