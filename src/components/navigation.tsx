"use client";
import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";

const links = [
  { href: "/studio", label: "Today", icon: "◷" },
  { href: "/studio/orders", label: "Orders", icon: "▤" },
  { href: "/studio/calendar", label: "Calendar", icon: "◫" },
  { href: "/studio/tasks", label: "Tasks", icon: "☑" },
  { href: "/studio/payments", label: "Payments", icon: "₹" },
];
function LinkLabel({ children }: { children: string }) {
  const { pending } = useLinkStatus();
  return <span aria-live="polite">{pending ? children + "…" : children}</span>;
}

export function QuickCapture() {
  const path = usePathname();
  if (path === "/studio/orders/new") return null;
  return (
    <Link className="quick-capture" href="/studio/orders/new">
      <LinkLabel>Quick Capture</LinkLabel>
    </Link>
  );
}

export default function Navigation() {
  const path = usePathname();
  return (
    <nav className="navigation" aria-label="Studio navigation">
      {links.map((link) => {
        const active =
          link.href === "/studio"
            ? path === link.href
            : path.startsWith(link.href);
        return (
          <Link
            className={`nav-link ${active ? "active" : ""}`}
            aria-current={active ? "page" : undefined}
            key={link.href}
            href={link.href}
          >
            <span aria-hidden="true" className="nav-icon">
              {link.icon}
            </span>
            <LinkLabel>{link.label}</LinkLabel>
          </Link>
        );
      })}
    </nav>
  );
}
