import type { OrderView } from "@/lib/orders";
import type { Task } from "@/lib/tasks";
import Link from "next/link";
import { resolveInitialDate } from "@/lib/calendar";
import CalendarView from "@/components/calendar-view";

export default function CalendarScreen({ orders, tasks, today, date }: { orders: OrderView[], tasks: Task[] | null, today: string, date?: string | string[] }) {
  const initialDate = resolveInitialDate(date, today);

  return (
    <>
      <div className="page-heading calendar-heading">
        <div>
          <h1>Calendar</h1>
          <p className="muted">Monthly orders, inquiries, and dated tasks.</p>
        </div>
        <Link className="primary action-link" href="/studio/orders/new">
          <span className="plus" aria-hidden="true">
            +
          </span>{" "}
          New order
        </Link>
      </div>

      <CalendarView
        orders={orders}
        tasks={tasks}
        today={today}
        initialDate={initialDate}
      />
    </>
  );
}
