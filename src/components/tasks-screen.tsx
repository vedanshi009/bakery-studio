import type { Task } from "@/lib/tasks";

import TaskBoard from "@/components/task-board";

export default function TasksView({ tasks, today }: { tasks?: Task[], today: string }) {
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Tasks</h1>
          <p>Your bakery to-do list.</p>
        </div>
      </div>

      <TaskBoard tasks={tasks} today={today} />
    </>
  );
}
