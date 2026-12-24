
import { getTasks } from "@/lib/task-data";
import { localDate } from "@/lib/domain";
import TaskBoard from "@/components/task-board";

export default async function TasksPage() {
  const tasks = await getTasks();

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Tasks</h1>
          <p>Your bakery to-do list.</p>
        </div>
      </div>

      <TaskBoard tasks={tasks} today={localDate()} />
    </>
  );
}
