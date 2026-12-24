import { z } from "zod";

export const taskSchema = z.object({
  id: z.uuid(),
  title: z.string().trim().min(1).max(200),
  notes: z.string().trim().max(4000),
  due_date: z.iso.date().nullable(),
  is_important: z.boolean(),
});

export type TaskInput = z.infer<typeof taskSchema>;

export type Task = TaskInput & {
  completed_at: string | null;
  created_at: string;
  updated_at: string;
};

export function selectTodayTasks(
  tasks: Task[],
  today: string,
): Task[] {
  const deadline = new Date(`${today}T00:00:00Z`);

  deadline.setUTCDate(deadline.getUTCDate() + 3);

  const upcomingLimit = deadline.toISOString().slice(0, 10);

  return tasks.filter((task) => {
    if (task.completed_at !== null) {
      return false;
    }

    return (
      task.is_important ||
      (task.due_date !== null &&
        task.due_date <= upcomingLimit)
    );
  });
}