import Link from "next/link";
import "./today.css";

export const metadata = { title: "Today · Cakewalk Studio" };


const quotes = [
  "Every celebration starts with a little flour.",
  "There is beauty in the ordinary.",
  "Trust the work of your own hands.",
  "Give yourself time to rise.",
  "Little things done with love matter.",
  "A good day leaves room for rest.",
  "Your hands make sweet memories.",
  "Let curiosity lead the way.",
  "There’s joy in the little details.",
  "One layer at a time is enough.",
  "You bring people together, slice by slice.",
  "Let today unfold at its own pace.",
  "Someone’s looking forward to your cake. 🎂",
  "Make room for a little joy today.",
  "Beautiful things take their own time.",
  "Leave a little room for imagination.",
  "What you create becomes part of someone’s story.",
  "Begin where you are, with what you have.",
  "A little buttercream can brighten a day.",
  "Progress has its own rhythm.",
  "Notice the good in the everyday.",
  "There is no one quite like you.",
  "There is something special about handmade.",
  "Not everything needs to be perfect to be wonderful.",
];

import { listOrders } from "@/lib/orders";
import { dueGroup, localDate, outstanding, sortOrders } from "@/lib/domain";
import OrderCard, { dateLabel } from "@/components/order-card";
import TodayRefresh from "@/components/today-refresh";
import { getTasks } from "@/lib/task-data";
import { selectTodayTasks } from "@/lib/tasks";

const groups = [
  { key: "overdue", label: "Overdue" },
  { key: "today", label: "Due today" },
  { key: "tomorrow", label: "Tomorrow" },
  { key: "upcoming", label: "Upcoming" },
  { key: "inquiries", label: "Unread inquiries" },
] as const;
export default async function TodayPage() {
  const [orders, tasks] = await Promise.all([
  listOrders(true),
  getTasks().catch(() => null),
]);

const now = new Date();
  const dayInIndia = Math.floor((now.getTime() + 330 * 60_000) / 86_400_000);
const todayTasks = tasks
  ? selectTodayTasks(tasks, localDate(now))
  : null;
  const active = orders.filter((o) =>
    ["overdue", "today", "tomorrow", "upcoming"].includes(dueGroup(o, now)),
  );
  return (
    <>
      <TodayRefresh />
      <div className="page-heading today-heading">
        <div>
          <p className="eyebrow">{dateLabel(localDate(now))}</p>
          <h1>Today</h1>
          <p className="daily-note">{quotes[dayInIndia % quotes.length]}</p>
        </div>
        <Link className="primary action-link" href="/studio/orders/new">
          <span className="plus" aria-hidden="true">
            +
          </span>{" "}
          New order
        </Link>
      </div>
      <div className="overview">
        <div>
          <strong>
            {active.filter((o) => dueGroup(o, now) === "today").length}
          </strong>
          <span>Due today</span>
        </div>
        <div>
          <strong>{active.reduce((n, o) => n + outstanding(o), 0)}</strong>
          <span>Requirements left</span>
        </div>
        <div>
          <strong>
            {orders.filter((o) => dueGroup(o, now) === "inquiries").length}
          </strong>
          <span>New inquiries</span>
        </div>
      </div>
      <div className="agenda">
        {[groups.slice(0, 2), groups.slice(2)].map((column, index) => (
          <div
            className="agenda-column"
            key={index === 0 ? "urgent" : "upcoming"}
          >
            {column.map((group) => {
              const groupOrders = orders.filter(
                (o) => dueGroup(o, now) === group.key,
              );
              const matching =
                group.key === "today"
                  ? [
                      ...sortOrders(groupOrders.filter((o) => o.urgent)),
                      ...sortOrders(groupOrders.filter((o) => !o.urgent)),
                    ]
                  : sortOrders(groupOrders);
              return (
                <section
                  key={group.key}
                  className={`agenda-group agenda-${group.key}`}
                  aria-label={group.label}
                >
                  <div className="section-heading">
                    <h2>{group.label}</h2>
                    <span className="count">{matching.length}</span>
                  </div>
                  {matching.length ? (
                    <div className="cards">
                      {matching.map((o) => (
                        <OrderCard
                          key={o.id}
                          order={o}
                          urgent={group.key === "overdue" || o.urgent}
                        />
                      ))}
                    </div>
                  ) : (
                    <p className="empty">
                      {group.key === "overdue"
                        ? "All caught up."
                        : group.key === "inquiries"
                          ? "No unread inquiries."
                          : "No orders."}
                    </p>
                  )}
                </section>
              );
            })}
          </div>
        ))}

<section className="agenda-group">
  <div className="section-heading">
    <h2>Your tasks</h2>
    <Link href="/studio/tasks">Manage tasks</Link>
  </div>

  {todayTasks === null ? (
    <p role="alert">Could not load tasks. Please try again.</p>
  ) : todayTasks.length === 0 ? (
    <p className="empty">No upcoming tasks.</p>
  ) : (
    <div className="cards">
      {todayTasks.map((task) => (
        <div key={task.id} className="rounded-lg border p-4">
          <strong>{task.title}</strong>

          {task.is_important && <span> · Important</span>}

          {task.due_date && (
            <p>{dateLabel(task.due_date)}</p>
          )}
        </div>
      ))}
    </div>
  )}
</section>

      </div>
    </>
  );
}
