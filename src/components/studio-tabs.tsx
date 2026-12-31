"use client";

import { useContext } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { localDate } from "@/lib/domain";
import { StudioContext } from "./studio-data";
import Today from "./today-screen";
import Orders from "./orders-screen";
import Calendar from "./calendar-screen";
import Tasks from "./tasks-screen";

export default function StudioTabs() {
  const path = usePathname();
  const dates = useSearchParams().getAll("date");
  const { orders, tasks, now, failed, retry } = useContext(StudioContext);
  const loading = <div className="studio-progress" role="status" aria-label="Loading page" />;
  if (!now) return loading;
  const today = localDate(now);
  function screen(clock: Date) {
    if (path === "/studio/tasks") return <Tasks tasks={tasks} today={today} />;
    if (!orders) return null;
    if (path === "/studio/orders") return <Orders orders={orders} />;
    if (path === "/studio/calendar") return (
      <Calendar orders={orders} tasks={tasks ?? null} today={today}
        date={dates.length > 1 ? dates : dates[0]} />
    );
    return <Today orders={orders} tasks={tasks} now={clock} />;
  }
  return (
    <>
      {failed && <p role="alert">Could not refresh studio data. <button onClick={retry}>Retry</button></p>}
      {screen(now) || (!failed && loading)}
      {path === "/studio/tasks" && !tasks && !failed && loading}
    </>
  );
}
