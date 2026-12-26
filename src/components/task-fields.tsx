"use client";

import type { TaskInput } from "@/lib/tasks";

export type TaskDraft = Omit<TaskInput, "id">;

export default function TaskFields({ draft, onChange, disabled = false }: {
  draft: TaskDraft;
  onChange: (draft: TaskDraft) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset disabled={disabled} className="fields editor-fieldset">
      <label>
        Task
        <input required maxLength={200} value={draft.title}
          onChange={e => onChange({ ...draft, title: e.target.value })}
          placeholder="Buy fresh cream..." />
      </label>
      <label>
        Notes
        <textarea maxLength={4000} rows={3} value={draft.notes}
          onChange={e => onChange({ ...draft, notes: e.target.value })} />
      </label>
      <label>
        Due date (optional)
        <input type="date" value={draft.due_date ?? ""}
          onChange={e => onChange({ ...draft, due_date: e.target.value || null })} />
      </label>
      <label className="check-row">
        <input type="checkbox" checked={draft.is_important}
          onChange={e => onChange({ ...draft, is_important: e.target.checked })} />
        Important
      </label>
    </fieldset>
  );
}
