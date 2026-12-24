import { z } from "zod";
import { sortOrders, type Order } from "./domain";
import type { Task } from "./tasks";

export interface CalendarCell {
  date: string;
  day: number;
  inCurrentMonth: boolean;
}

export interface CalendarDayGroup<TOrder extends Order = Order> {
  orders: TOrder[];
  inquiries: TOrder[];
  tasks: Task[];
}

export function resolveInitialDate(
  param: string | string[] | undefined,
  fallback: string,
): string {
  const value = Array.isArray(param) ? param[0] : param;
  if (!value) return fallback;
  return z.iso.date().safeParse(value).success ? value : fallback;
}

export function countCakes(orders: Order[]): number {
  return orders.reduce((sum, order) => sum + order.cakes.length, 0);
}

export function monthKey(date: string): string {
  return date.slice(0, 7);
}

export function parseYearMonth(yearMonth: string): {
  year: number;
  month: number;
} {
  const [year, month] = yearMonth.split("-").map(Number);
  return { year, month };
}

export function daysInMonth(yearMonth: string): number {
  const { year, month } = parseYearMonth(yearMonth);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function shiftMonth(yearMonth: string, delta: number): string {
  const { year, month } = parseYearMonth(yearMonth);
  const shifted = new Date(Date.UTC(year, month - 1 + delta, 1));
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export function clampDateToMonth(
  selectedDate: string,
  targetMonth: string,
): string {
  const day = Number(selectedDate.slice(8, 10));
  const clamped = Math.min(day, daysInMonth(targetMonth));
  return `${targetMonth}-${String(clamped).padStart(2, "0")}`;
}

export function formatMonthHeading(yearMonth: string): string {
  const { year, month } = parseYearMonth(yearMonth);
  return new Intl.DateTimeFormat("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, 1)));
}

export function buildMonthGrid(yearMonth: string): CalendarCell[] {
  const { year, month } = parseYearMonth(yearMonth);
  const firstDay = new Date(Date.UTC(year, month - 1, 1));
  // Week starts on Sunday (0) through Saturday (6).
  const startOffset = firstDay.getUTCDay();
  const totalDays = daysInMonth(yearMonth);
  const cellCount = Math.ceil((startOffset + totalDays) / 7) * 7;

  const cells: CalendarCell[] = [];
  for (let i = 0; i < cellCount; i += 1) {
    const cellDate = new Date(Date.UTC(year, month - 1, 1 - startOffset + i));
    const y = cellDate.getUTCFullYear();
    const m = String(cellDate.getUTCMonth() + 1).padStart(2, "0");
    const d = cellDate.getUTCDate();
    const iso = `${y}-${m}-${String(d).padStart(2, "0")}`;
    cells.push({
      date: iso,
      day: d,
      inCurrentMonth: iso.startsWith(yearMonth),
    });
  }
  return cells;
}

function sortTasks(tasks: Task[]): Task[] {
  return [...tasks].sort((a, b) => {
    const aDone = a.completed_at !== null ? 1 : 0;
    const bDone = b.completed_at !== null ? 1 : 0;
    if (aDone !== bDone) return aDone - bDone;
    if (a.is_important !== b.is_important) return a.is_important ? -1 : 1;
    return b.created_at.localeCompare(a.created_at);
  });
}

export function getCalendarOrderDate(order: Order): string | null {
  if (order.status === "cancelled" || order.status === "draft") return null;
  if (order.status === "inquiry") {
    return order.requested_date ?? order.due_date;
  }
  return order.due_date;
}

export function groupCalendarItems<TOrder extends Order>(
  orders: TOrder[],
  tasks: Task[] | null,
): Map<string, CalendarDayGroup<TOrder>> {
  const map = new Map<string, CalendarDayGroup<TOrder>>();

  const ensure = (date: string): CalendarDayGroup<TOrder> => {
    let group = map.get(date);
    if (!group) {
      group = { orders: [], inquiries: [], tasks: [] };
      map.set(date, group);
    }
    return group;
  };

  for (const order of orders) {
    const date = getCalendarOrderDate(order);
    if (!date) continue;
    const group = ensure(date);
    if (order.status === "inquiry") {
      group.inquiries.push(order);
    } else {
      group.orders.push(order);
    }
  }

  if (tasks) {
    for (const task of tasks) {
      if (!task.due_date) continue;
      ensure(task.due_date).tasks.push(task);
    }
  }

  for (const group of map.values()) {
    group.orders = sortOrders(group.orders);
    group.inquiries = sortOrders(group.inquiries);
    group.tasks = sortTasks(group.tasks);
  }

  return map;
}
