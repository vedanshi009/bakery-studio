import { describe, expect, it } from "vitest";
import {
  buildMonthGrid,
  clampDateToMonth,
  countCakes,
  daysInMonth,
  getCalendarOrderDate,
  groupCalendarItems,
  monthKey,
  resolveInitialDate,
  shiftMonth,
} from "../src/lib/calendar";
import { newOrder, type Order } from "../src/lib/domain";
import type { Task } from "../src/lib/tasks";

function makeOrder(overrides: Partial<Order> = {}): Order {
  return {
    ...newOrder(),
    status: "confirmed",
    due_date: "2026-12-24",
    ...overrides,
  };
}

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: crypto.randomUUID(),
    title: "Buy butter",
    notes: "",
    due_date: "2026-12-24",
    is_important: false,
    completed_at: null,
    created_at: "2026-12-20T10:00:00Z",
    updated_at: "2026-12-20T10:00:00Z",
    ...overrides,
  };
}

describe("calendar date utilities", () => {
  it("extracts year-month keys and shifts across year boundaries", () => {
    expect(monthKey("2026-12-24")).toBe("2026-12");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2027-01", -1)).toBe("2026-12");
    expect(shiftMonth("2024-02", 1)).toBe("2024-03");
  });

  it("handles days in month including leap years", () => {
    expect(daysInMonth("2024-02")).toBe(29);
    expect(daysInMonth("2026-02")).toBe(28);
    expect(daysInMonth("2028-02")).toBe(29);
    expect(daysInMonth("2026-04")).toBe(30);
    expect(daysInMonth("2026-12")).toBe(31);
  });

  it("clamps selected dates when moving to shorter months", () => {
    expect(clampDateToMonth("2026-01-31", "2026-02")).toBe("2026-02-28");
    expect(clampDateToMonth("2024-01-31", "2024-02")).toBe("2024-02-29");
    expect(clampDateToMonth("2026-03-31", "2026-04")).toBe("2026-04-30");
    expect(clampDateToMonth("2026-12-15", "2027-01")).toBe("2027-01-15");
  });

  it("builds complete Sunday-Saturday week grids with adjacent-month padding", () => {
    const dec2026 = buildMonthGrid("2026-12");
    expect(dec2026.length % 7).toBe(0);
    expect(dec2026[0]).toEqual({
      date: "2026-11-29",
      day: 29,
      inCurrentMonth: false,
    });
    expect(dec2026[2]).toEqual({
      date: "2026-12-01",
      day: 1,
      inCurrentMonth: true,
    });
    expect(dec2026.filter((c) => c.inCurrentMonth)).toHaveLength(31);
    expect(dec2026.at(-1)?.date).toBe("2027-01-02");

    // February 2026 starts on Sunday and has 28 days (exact 4-week grid).
    const feb2026 = buildMonthGrid("2026-02");
    expect(feb2026).toHaveLength(28);
    expect(feb2026.every((c) => c.inCurrentMonth)).toBe(true);
    expect(feb2026[0].date).toBe("2026-02-01");
    expect(feb2026.at(-1)?.date).toBe("2026-02-28");

    // Leap-year February 2024 has 29 in-month days.
    const feb2024 = buildMonthGrid("2024-02");
    expect(feb2024.filter((c) => c.inCurrentMonth)).toHaveLength(29);
    expect(feb2024.some((c) => c.date === "2024-02-29")).toBe(true);
  });
});

describe("calendar grouping and sorting", () => {
  it("excludes cancelled orders, draft orders, and undated tasks", () => {
    const orders = [
      makeOrder({ id: "00000000-0000-4000-8000-000000000001", status: "cancelled" }),
      makeOrder({ id: "00000000-0000-4000-8000-000000000002", due_date: null }),
      makeOrder({
        id: "00000000-0000-4000-8000-000000000003",
        status: "draft",
        due_date: "2026-12-24",
        requested_date: "2026-12-24",
      }),
    ];
    const tasks = [makeTask({ due_date: null })];
    const grouped = groupCalendarItems(orders, tasks);
    expect(grouped.size).toBe(0);
    expect(getCalendarOrderDate(orders[2])).toBeNull();
  });

  it("places dated inquiries separately using requested_date (falling back to due_date)", () => {
    const inquiryWithRequested = makeOrder({
      id: "00000000-0000-4000-8000-000000000010",
      status: "inquiry",
      requested_date: "2026-12-26",
      due_date: "2026-12-28",
    });
    const inquiryWithDueOnly = makeOrder({
      id: "00000000-0000-4000-8000-000000000011",
      status: "inquiry",
      requested_date: null,
      due_date: "2026-12-27",
    });
    const confirmedOrder = makeOrder({
      id: "00000000-0000-4000-8000-000000000012",
      status: "confirmed",
      due_date: "2026-12-26",
    });

    expect(getCalendarOrderDate(inquiryWithRequested)).toBe("2026-12-26");
    expect(getCalendarOrderDate(inquiryWithDueOnly)).toBe("2026-12-27");

    const grouped = groupCalendarItems(
      [inquiryWithRequested, inquiryWithDueOnly, confirmedOrder],
      [],
    );
    expect(grouped.get("2026-12-26")?.orders).toHaveLength(1);
    expect(grouped.get("2026-12-26")?.inquiries).toHaveLength(1);
    expect(grouped.get("2026-12-27")?.inquiries).toHaveLength(1);
    expect(grouped.get("2026-12-28")).toBeUndefined();
  });

  it("sorts orders with untimed orders after timed orders and completed orders included", () => {
    const untimed = makeOrder({
      id: "00000000-0000-4000-8000-000000000020",
      fulfillment_time: null,
    });
    const late = makeOrder({
      id: "00000000-0000-4000-8000-000000000021",
      fulfillment_time: "18:00",
      status: "completed",
    });
    const early = makeOrder({
      id: "00000000-0000-4000-8000-000000000022",
      fulfillment_time: "09:30",
    });

    const grouped = groupCalendarItems([untimed, late, early], []);
    const dayOrders = grouped.get("2026-12-24")?.orders ?? [];
    expect(dayOrders.map((o) => o.id)).toEqual([early.id, late.id, untimed.id]);
  });

  it("sorts incomplete tasks before completed, important first", () => {
    const doneImportant = makeTask({
      id: "00000000-0000-4000-8000-000000000030",
      is_important: true,
      completed_at: "2026-12-24T08:00:00Z",
    });
    const openRegular = makeTask({
      id: "00000000-0000-4000-8000-000000000031",
      is_important: false,
      created_at: "2026-12-20T09:00:00Z",
    });
    const openImportant = makeTask({
      id: "00000000-0000-4000-8000-000000000032",
      is_important: true,
      created_at: "2026-12-19T09:00:00Z",
    });

    const grouped = groupCalendarItems(
      [],
      [doneImportant, openRegular, openImportant],
    );
    expect(grouped.get("2026-12-24")?.tasks.map((t) => t.id)).toEqual([
      openImportant.id,
      openRegular.id,
      doneImportant.id,
    ]);
  });

  it("handles null tasks (fetch failure) without dropping orders", () => {
    const order = makeOrder();
    const grouped = groupCalendarItems([order], null);
    expect(grouped.get("2026-12-24")?.orders).toHaveLength(1);
    expect(grouped.get("2026-12-24")?.tasks).toEqual([]);
  });

  it("validates calendar date query params and counts cakes separately from orders", () => {
    expect(resolveInitialDate("2026-12-30", "2026-12-24")).toBe("2026-12-30");
    expect(resolveInitialDate(["2027-01-05", "2027-01-06"], "2026-12-24")).toBe(
      "2027-01-05",
    );
    expect(resolveInitialDate("not-a-date", "2026-12-24")).toBe("2026-12-24");
    expect(resolveInitialDate(undefined, "2026-12-24")).toBe("2026-12-24");

    const single = makeOrder(); // 1 cake from newOrder()
    const multi = makeOrder({
      cakes: [...single.cakes, ...single.cakes, ...single.cakes],
    });
    expect(countCakes([single, multi])).toBe(4);
    expect(countCakes([])).toBe(0);
  });
});
