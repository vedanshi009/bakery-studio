
"use client";
import { invalidateStudio } from "./studio-data";

import { useRef, useState } from "react";
import type { FormEvent } from "react";
import type { Task, TaskInput } from "@/lib/tasks";
import TaskFields from "@/components/task-fields";
import {
  createTask,
  updateTask,
  setTaskCompleted,
  deleteTask,
} from "@/app/task-actions";

type Props = {
  tasks?: Task[];
  today: string;
};

const emptyDraft = {
  title: "",
  notes: "",
  due_date: null,
  is_important: false,
};

export default function TaskBoard({ tasks, today }: Props) {
  const [draft, setDraft] = useState<Omit<TaskInput, "id">>(emptyDraft);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const createId = useRef<string | null>(null);

  const active = (tasks ?? []).filter((task) => !task.completed_at);
  const completed = (tasks ?? []).filter((task) => task.completed_at);

  function resetForm() {
    setDraft(emptyDraft);
    setEditingId(null);
    createId.current = null;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (busy || !tasks) return;

    setBusy(true);
    setError("");

    try {
      const id =
        editingId ??
        (createId.current ??= crypto.randomUUID());

      const payload = { id, ...draft };

      const result = editingId
        ? await updateTask(payload)
        : await createTask(payload);

      if (!result.ok) {
        setError(result.error);
        return;
      }

      invalidateStudio("tasks");
      resetForm();
    } catch {
      setError("Could not confirm the save. Check your tasks.");
    } finally {
      setBusy(false);
    }
  }

  function startEditing(task: Task) {
    setEditingId(task.id);
    setDraft({
      title: task.title,
      notes: task.notes,
      due_date: task.due_date,
      is_important: task.is_important,
    });
    setError("");
  }

  async function changeCompletion(task: Task) {
    setBusy(true);
    setError("");

    try {
      const result = await setTaskCompleted({
        id: task.id,
        completed: !task.completed_at,
      });

      if (!result.ok) setError(result.error);
      else invalidateStudio("tasks");
    } catch {
      setError("Could not change task status.");
    } finally {
      setBusy(false);
    }
  }

  async function removeTask(id: string) {
    if (!window.confirm("Delete this task?")) return;

    setBusy(true);
    setError("");

    try {
      const result = await deleteTask(id);

      if (!result.ok) {
        setError(result.error);
      } else {
        invalidateStudio("tasks");
        if (editingId === id) resetForm();
      }
    } catch {
      setError("Could not delete task.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <form onSubmit={submit} className="space-y-3">
        <h2>{editingId ? "Edit task" : "New task"}</h2>

        <TaskFields draft={draft} onChange={setDraft} disabled={busy || !tasks} />

        <button className="primary" disabled={busy || !tasks}>
          {busy
            ? "Saving..."
            : editingId
              ? "Save changes"
              : "Add task"}
        </button>

        {editingId && (
          <button
            type="button"
            disabled={busy}
            onClick={resetForm}
          >
            Cancel
          </button>
        )}
      </form>

      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}

      {tasks && <section>
        <h2>Active tasks ({active.length})</h2>

        {active.length === 0 && (
          <p className="empty">All caught up!</p>
        )}

        {active.map((task) => (
          <div
            key={task.id}
            className="mb-3 rounded-lg border p-4"
          >
            <strong>{task.title}</strong>

            {task.is_important && <span> · Important</span>}

            {task.due_date && (
              <p>
                {task.due_date}
                {task.due_date < today && " · Overdue"}
              </p>
            )}

            {task.notes && <p>{task.notes}</p>}

            <div className="mt-3 flex flex-wrap gap-4">
              <button
                disabled={busy}
                onClick={() => changeCompletion(task)}
              >
                Complete
              </button>

              <button
                disabled={busy}
                onClick={() => startEditing(task)}
              >
                Edit
              </button>

              <button
                disabled={busy}
                onClick={() => removeTask(task.id)}
              >
                Delete
              </button>
            </div>
          </div>
        ))}
      </section>}

      {tasks && <details>
        <summary>Completed tasks ({completed.length})</summary>

        {completed.map((task) => (
          <div key={task.id} className="border-b p-3">
            <span className="line-through">{task.title}</span>

            <button
              className="ml-4"
              disabled={busy}
              onClick={() => changeCompletion(task)}
            >
              Reopen
            </button>
          </div>
        ))}
      </details>}
    </div>
  );
}
