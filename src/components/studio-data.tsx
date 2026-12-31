"use client";

import { createContext, useEffect, useRef, useState, type ReactNode } from "react";
import { parseCookieHeader, stringFromBase64URL } from "@supabase/ssr";
import { usePathname } from "next/navigation";
import type { OrderView } from "@/lib/orders";
import type { Task } from "@/lib/tasks";
import { isStudioTab } from "./navigation";

type Lists = { orders: OrderView[]; tasks: Task[] };
type List = keyof Lists;
type Snapshot = Partial<Lists>;
type ReadResult = { [K in List]?: Lists[K] | null };
const lists: List[] = ["orders", "tasks"];
const freshness = 60_000;
export const StudioContext = createContext<Snapshot & { now?: Date; failed?: boolean; retry?: () => void }>({});

export function invalidateStudio(list: List) {
  window.dispatchEvent(new CustomEvent("studio-write", { detail: list }));
}

// A token refresh changes the cookie, but retains session_id. This hint only
// evicts data. The route independently verifies the user, owner row and claims.
function browserSession() {
  try {
    const project = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).hostname.split(".")[0];
    const name = "sb-" + project + "-auth-token";
    const jar = new Map(parseCookieHeader(document.cookie).map(c => [c.name, c.value]));
    let value = jar.get(name) ?? "";
    for (let i = 0; jar.has(name + "." + i); i++) value += jar.get(name + "." + i);
    if (!value) return null;
    const stored = JSON.parse(value.startsWith("base64-") ? stringFromBase64URL(value.slice(7)) : value);
    return JSON.parse(stringFromBase64URL(stored.access_token.split(".")[1])).session_id;
  } catch {
    return null;
  }
}

export default function StudioData({ session, children }: {
  session: string;
  children: ReactNode;
}) {
  const path = usePathname();
  const refresh = useRef<() => void>(() => {});
  const [snapshot, setSnapshot] = useState<Snapshot>({});
  const [now, setNow] = useState<Date>();
  const [failed, setFailed] = useState(false);
  const [expired, setExpired] = useState(false);

  useEffect(() => {
    const updated = { orders: 0, tasks: 0 };
    let pending: AbortController | undefined;
    let closed = false;

    function clear() {
      closed = true;
      pending?.abort();
      setSnapshot({});
      setExpired(true);
    }

    function expire() {
      clear();
      location.replace("/login");
    }

    function checkSession() {
      if (!closed && browserSession() !== session) expire();
    }

    async function check() {
      if (closed) return;
      if (browserSession() !== session) return expire();
      if (document.hidden || !isStudioTab(location.pathname)) return;
      const time = new Date();
      setNow(time);
      if (pending) return;
      const path = location.pathname;
      const needed = lists.filter(key => {
        if (path === "/studio/tasks" && key === "orders") return false;
        if (path === "/studio/orders" && key === "tasks") return false;
        return time.getTime() - updated[key] >= freshness;
      });
      if (!needed.length) return;
      const controller = new AbortController();
      pending = controller;
      const query = new URLSearchParams(needed.map(key => [key, "1"]));
      try {
        const response = await fetch("/studio/data?" + query, {
          headers: { "X-Studio-Session": session },
          cache: "no-store",
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if ([401, 403].includes(response.status)) return expire();
        if (!response.ok) throw new Error("Refresh failed");
        const result: ReadResult = await response.json();
        if (controller.signal.aborted) return;
        if (browserSession() !== session) return expire();
        for (const key of needed) {
          if (result[key]) updated[key] = Date.now();
        }
        setFailed(needed.some(key => !result[key]));
        setSnapshot(previous => ({
          orders: result.orders ?? previous.orders,
          tasks: result.tasks ?? previous.tasks,
        }));
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      } finally {
        if (pending === controller) {
          pending = undefined;
          if (path !== location.pathname) void check();
        }
      }
    }

    function invalidate(event: Event) {
      const key: List = (event as CustomEvent<List>).detail;
      updated[key] = 0;
      pending?.abort();
      pending = undefined;
      // A confirmed write makes the old list unsafe to reuse, even if the read fails.
      setSnapshot(previous => ({ ...previous, [key]: undefined }));
      void check();
    }

    checkSession();
    const timer = window.setInterval(check, 30_000);
    window.addEventListener("studio-write", invalidate);
    window.addEventListener("studio-logout", clear);
    window.cookieStore?.addEventListener("change", checkSession);
    window.addEventListener("focus", check);
    window.addEventListener("pageshow", check);
    document.addEventListener("visibilitychange", check);
    refresh.current = check;
    return () => {
      pending?.abort();
      window.clearInterval(timer);
      window.removeEventListener("studio-write", invalidate);
      window.removeEventListener("studio-logout", clear);
      window.cookieStore?.removeEventListener("change", checkSession);
      window.removeEventListener("focus", check);
      window.removeEventListener("pageshow", check);
      document.removeEventListener("visibilitychange", check);
      refresh.current = () => {};
    };
  }, [session]);

  useEffect(() => {
    const timer = window.setTimeout(() => refresh.current(), 0);
    return () => window.clearTimeout(timer);
  }, [path]);

  if (expired) return null;
  return (
    <StudioContext.Provider value={{ ...snapshot, now, failed, retry: () => refresh.current() }}>
      {children}
    </StudioContext.Provider>
  );
}
