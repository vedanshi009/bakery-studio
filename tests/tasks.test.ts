
import { describe, expect, it } from "vitest";
import { selectTodayTasks } from "../src/lib/tasks";
import type { Task } from "../src/lib/tasks";

const today = "2026-12-24";

const baseTask: Task = {
  id: "00000000-0000-4000-8000-000000000001",
  title: "Buy fresh cream",
  notes: "",
  due_date: null,
  is_important: false,
  completed_at: null,
  created_at: "2026-12-24T00:00:00Z",
  updated_at: "2026-12-24T00:00:00Z",
};

describe("selectTodayTasks", () => {
  it("includes overdue tasks", () => {
    const task = { ...baseTask, due_date: "2026-12-23" };

    expect(selectTodayTasks([task], today)).toEqual([task]);
  });

  it("includes tasks due today", () => {
    const task = { ...baseTask, due_date: today };

    expect(selectTodayTasks([task], today)).toEqual([task]);
  });

  it("includes tasks due within three days", () => {
    const task = { ...baseTask, due_date: "2026-12-27" };

    expect(selectTodayTasks([task], today)).toEqual([task]);
  });

  it("excludes non-important tasks beyond three days", () => {
    const task = { ...baseTask, due_date: "2026-12-28" };

    expect(selectTodayTasks([task], today)).toEqual([]);
  });

  it("includes important undated tasks", () => {
    const task = { ...baseTask, is_important: true };

    expect(selectTodayTasks([task], today)).toEqual([task]);
  });

  it("excludes ordinary undated tasks", () => {
    expect(selectTodayTasks([baseTask], today)).toEqual([]);
  });

  it("excludes completed tasks even if important", () => {
    const task = {
      ...baseTask,
      is_important: true,
      completed_at: "2026-12-24T10:00:00Z",
    };

    expect(selectTodayTasks([task], today)).toEqual([]);
  });
});
