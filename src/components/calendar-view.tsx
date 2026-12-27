"use client";

import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import {
  buildMonthGrid,
  clampDateToMonth,
  countCakes,
  formatMonthHeading,
  groupCalendarItems,
  monthKey,
  shiftMonth,
} from "@/lib/calendar";
import { addDays, displayStatus, formatPrice, isActive, orderTotal, type Order } from "@/lib/domain";
import type { Task } from "@/lib/tasks";
import { dateLabel, timeLabel } from "./order-card";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export default function CalendarView<TOrder extends Order>({
  orders,
  tasks,
  today,
  initialDate,
}: {
  orders: TOrder[];
  tasks: Task[] | null;
  today: string;
  initialDate?: string;
}) {
  const startDate = initialDate ?? today;
  const [activeMonth, setActiveMonth] = useState(() => monthKey(startDate));
  const [selectedDate, setSelectedDate] = useState(startDate);
  const gridRef = useRef<HTMLDivElement>(null);

  const grouped = useMemo(
    () => groupCalendarItems(orders, tasks),
    [orders, tasks],
  );
  const cells = useMemo(() => buildMonthGrid(activeMonth), [activeMonth]);

  const selected = grouped.get(selectedDate) ?? {
    orders: [],
    inquiries: [],
    tasks: [],
  };
  const selectedCakeCount = countCakes(selected.orders);

  function syncUrl(date: string) {
    if (typeof window === "undefined") return;
    const url = `/studio/calendar?date=${date}`;
    window.history.replaceState(null, "", url);
  }

  function focusDateCell(date: string) {
    window.requestAnimationFrame(() => {
      const target = gridRef.current?.querySelector<HTMLButtonElement>(
        `[data-date="${date}"]`,
      );
      target?.focus();
    });
  }

  function handleMonthChange(delta: number) {
    const nextMonth = shiftMonth(activeMonth, delta);
    const nextDate = clampDateToMonth(selectedDate, nextMonth);
    setActiveMonth(nextMonth);
    setSelectedDate(nextDate);
    syncUrl(nextDate);
  }

  function handleToday() {
    setActiveMonth(monthKey(today));
    setSelectedDate(today);
    syncUrl(today);
  }

  function handleSelectDate(date: string, inCurrentMonth: boolean) {
    setSelectedDate(date);
    if (!inCurrentMonth) {
      setActiveMonth(monthKey(date));
    }
    syncUrl(date);
  }

  function handleGridKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    date: string,
  ) {
    let nextDate: string | null = null;
    if (event.key === "ArrowLeft") nextDate = addDays(date, -1);
    else if (event.key === "ArrowRight") nextDate = addDays(date, 1);
    else if (event.key === "ArrowUp") nextDate = addDays(date, -7);
    else if (event.key === "ArrowDown") nextDate = addDays(date, 7);
    else if (event.key === "Home") nextDate = `${activeMonth}-01`;
    else if (event.key === "End") {
      const inMonth = cells.filter((c) => c.inCurrentMonth);
      nextDate = inMonth.at(-1)?.date ?? null;
    }
    if (!nextDate) return;
    event.preventDefault();
    const nextMonth = monthKey(nextDate);
    if (nextMonth !== activeMonth) setActiveMonth(nextMonth);
    setSelectedDate(nextDate);
    syncUrl(nextDate);
    focusDateCell(nextDate);
  }

  return (
    <div className="calendar-layout">
      <section className="panel calendar-panel" aria-label="Monthly calendar">
        <div className="calendar-toolbar">
          <h2 className="calendar-month-title">
            {formatMonthHeading(activeMonth)}
          </h2>
          <div className="calendar-controls">
            <button
              type="button"
              className="secondary calendar-nav-btn"
              onClick={() => handleMonthChange(-1)}
              aria-label="Previous month"
            >
              ‹
            </button>
            <button
              type="button"
              className="secondary calendar-today-btn"
              onClick={handleToday}
            >
              Today
            </button>
            <button
              type="button"
              className="secondary calendar-nav-btn"
              onClick={() => handleMonthChange(1)}
              aria-label="Next month"
            >
              ›
            </button>
          </div>
        </div>

        <div className="calendar-legend" aria-label="Calendar legend">
          <span className="legend-item">
            <span className="cal-badge cal-badge-order" aria-hidden="true">
              O
            </span>
            Orders
          </span>
          <span className="legend-item">
            <span className="cal-badge cal-badge-inquiry" aria-hidden="true">
              I
            </span>
            Inquiries
          </span>
          <span className="legend-item">
            <span className="cal-badge cal-badge-task" aria-hidden="true">
              T
            </span>
            Tasks
          </span>
        </div>

        {tasks === null && (
          <p role="alert" className="calendar-alert">
            Could not load tasks. Order and inquiry counts are shown below.
          </p>
        )}

        <div className="calendar-weekdays" aria-hidden="true">
          {WEEKDAYS.map((day) => (
            <span key={day}>{day}</span>
          ))}
        </div>

        <div
          ref={gridRef}
          className="calendar-grid"
          role="group"
          aria-label={formatMonthHeading(activeMonth)}
        >
          {cells.map((cell) => {
            const items = grouped.get(cell.date);
            const orderCount = items?.orders.length ?? 0;
            const inquiryCount = items?.inquiries.length ?? 0;
            const taskCount = items?.tasks.length ?? 0;
            const allOrdersCompleted =
              orderCount > 0 &&
              items!.orders.every((o) => o.status === "completed");
            const allTasksCompleted =
              taskCount > 0 &&
              items!.tasks.every((t) => t.completed_at !== null);
            const isToday = cell.date === today;
            const isSelected = cell.date === selectedDate;

            const ariaParts = [dateLabel(cell.date)];
            if (orderCount > 0)
              ariaParts.push(
                `${orderCount} order${orderCount === 1 ? "" : "s"}${allOrdersCompleted ? " (completed)" : ""}`,
              );
            if (inquiryCount > 0)
              ariaParts.push(
                `${inquiryCount} inquir${inquiryCount === 1 ? "y" : "ies"}`,
              );
            if (tasks !== null && taskCount > 0)
              ariaParts.push(
                `${taskCount} task${taskCount === 1 ? "" : "s"}${allTasksCompleted ? " (completed)" : ""}`,
              );

            return (
              <button
                key={cell.date}
                type="button"
                data-date={cell.date}
                className={[
                  "calendar-cell",
                  cell.inCurrentMonth ? "" : "outside-month",
                  isToday ? "is-today" : "",
                  isSelected ? "is-selected" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                aria-label={ariaParts.join(", ")}
                aria-pressed={isSelected}
                onClick={() =>
                  handleSelectDate(cell.date, cell.inCurrentMonth)
                }
                onKeyDown={(event) => handleGridKeyDown(event, cell.date)}
              >
                <span className="calendar-day-num">{cell.day}</span>
                <span className="calendar-counts" aria-hidden="true">
                  {orderCount > 0 && (
                    <span
                      className={`cal-badge cal-badge-order ${allOrdersCompleted ? "is-complete" : ""}`}
                    >
                      {allOrdersCompleted ? `✓${orderCount}` : orderCount}
                    </span>
                  )}
                  {inquiryCount > 0 && (
                    <span className="cal-badge cal-badge-inquiry">
                      {inquiryCount}
                    </span>
                  )}
                  {tasks !== null && taskCount > 0 && (
                    <span
                      className={`cal-badge cal-badge-task ${allTasksCompleted ? "is-complete" : ""}`}
                    >
                      {allTasksCompleted ? `✓${taskCount}` : taskCount}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section
        className="panel calendar-detail"
        aria-label={`Schedule for ${dateLabel(selectedDate)}`}
      >
        <div className="section-heading calendar-detail-heading">
          <div>
            <h2>{dateLabel(selectedDate)}</h2>
            {selectedDate === today && (
              <span className="eyebrow">Today</span>
            )}
          </div>
          <Link className="text-button" href="/studio/orders/new">
            + New order
          </Link>
        </div>

        <div className="calendar-section">
          <div className="section-heading">
            <h3>Orders</h3>
            <span className="count">
              {selected.orders.length} order
              {selected.orders.length === 1 ? "" : "s"}
              {selected.orders.length > 0
                ? ` · ${selectedCakeCount} cake${selectedCakeCount === 1 ? "" : "s"}`
                : ""}
            </span>
          </div>
          {selected.orders.length > 0 ? (
            <div className="calendar-list">
              {selected.orders.map((order) => {
                const isCompleted = order.status === "completed";
                return (
                  <Link
                    key={order.id}
                    href={`/studio/orders/${order.id}`}
                    className={`calendar-item calendar-order ${isCompleted ? "is-complete" : ""}`}
                  >
                    <div className="row spread">
                      <strong>
                        {order.customer?.name ?? "Customer pending"}
                      </strong>
                      <span className={`status status-${isActive(order.status) ? "confirmed" : order.status}`}>
                        {isCompleted ? "✓ Done" : displayStatus(order.status)}
                      </span>
                    </div>
                    <p className="muted">
                      {order.fulfillment_time
                        ? timeLabel(order.fulfillment_time)
                        : "Time pending"}
                      {" · "}
                      {order.fulfillment}
                      {order.occasion ? ` · ${order.occasion}` : ""}
                    </p>
                    <div className="row spread">
                      <span className="muted">
                        {order.cakes.length} cake
                        {order.cakes.length === 1 ? "" : "s"}
                      </span>
                      <span className="price">
                        {formatPrice(orderTotal(order))}
                      </span>
                    </div>
                  </Link>
                );
              })}
            </div>
          ) : (
            <p className="empty">No orders scheduled.</p>
          )}
        </div>

        {selected.inquiries.length > 0 && (
          <div className="calendar-section">
            <div className="section-heading">
              <h3>Inquiries (tentative)</h3>
              <span className="count">{selected.inquiries.length}</span>
            </div>
            <div className="calendar-list">
              {selected.inquiries.map((inquiry) => (
                <Link
                  key={inquiry.id}
                  href={`/studio/orders/${inquiry.id}`}
                  className="calendar-item calendar-inquiry"
                >
                  <div className="row spread">
                    <strong>
                      {inquiry.customer?.name ?? "Customer pending"}
                    </strong>
                    <span className="status status-inquiry">
                      {!inquiry.reviewed_at ? "Unread inquiry" : "Inquiry"}
                    </span>
                  </div>
                  <p className="muted">
                    {inquiry.fulfillment_time
                      ? timeLabel(inquiry.fulfillment_time)
                      : "Time pending"}
                    {" · "}
                    {inquiry.requested_date
                      ? "Requested date"
                      : "Due date"}
                    {inquiry.occasion ? ` · ${inquiry.occasion}` : ""}
                  </p>
                </Link>
              ))}
            </div>
          </div>
        )}

        <div className="calendar-section">
          <div className="section-heading">
            <h3>Tasks</h3>
            {tasks !== null && (
              <span className="count">{selected.tasks.length}</span>
            )}
          </div>
          {tasks === null ? (
            <p role="alert" className="calendar-alert">
              Could not load tasks. Please try again.
            </p>
          ) : selected.tasks.length > 0 ? (
            <div className="calendar-list">
              {selected.tasks.map((task) => {
                const isCompleted = task.completed_at !== null;
                return (
                  <Link
                    key={task.id}
                    href="/studio/tasks"
                    className={`calendar-item calendar-task ${isCompleted ? "is-complete" : ""}`}
                  >
                    <div className="row spread">
                      <span
                        className={
                          isCompleted ? "calendar-task-done" : "calendar-task-title"
                        }
                      >
                        {isCompleted ? "✓ " : ""}
                        {task.title}
                      </span>
                      {task.is_important && !isCompleted && (
                        <span className="status status-ready">Important</span>
                      )}
                      {isCompleted && (
                        <span className="status status-completed">Done</span>
                      )}
                    </div>
                    {task.notes && (
                      <p className="muted ellipsis">{task.notes}</p>
                    )}
                  </Link>
                );
              })}
            </div>
          ) : (
            <p className="empty">No tasks due.</p>
          )}
        </div>
      </section>
    </div>
  );
}
