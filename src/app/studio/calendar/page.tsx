import Link from "next/link";
import { listOrders } from "@/lib/orders";
import { getTasks } from "@/lib/task-data";
import { localDate } from "@/lib/domain";
import { resolveInitialDate } from "@/lib/calendar";
import CalendarView from "@/components/calendar-view";
import TodayRefresh from "@/components/today-refresh";

export default async function CalendarPage({
  searchParams,
}: {
  searchParams?: Promise<{ date?: string | string[] }>;
}) {
  const [orders, tasks, resolvedParams] = await Promise.all([
    listOrders(),
    getTasks().catch(() => null),
    searchParams ?? Promise.resolve(undefined),
  ]);
  const today = localDate();
  const initialDate = resolveInitialDate(resolvedParams?.date, today);

  return (
    <>
      <TodayRefresh />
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
