"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const links = [
  { href: "/studio", label: "Today", icon: "◷" },
  { href: "/studio/orders", label: "Orders", icon: "▤" },
  { href: "/studio/orders/new", label: "New order", icon: "+" },
  { href: "/studio/tasks", label: "Tasks", icon: "☑" },
  { href: "/studio/settings", label: "Settings", icon: "⚙" },
];
export default function Navigation() {
  const path = usePathname();
  return (
    <nav className="navigation" aria-label="Studio navigation">
      {links.map((link) => {
        const active =
          link.href === "/studio" || link.href === "/studio/orders/new"
            ? path === link.href
            : path.startsWith(link.href) && path !== "/studio/orders/new";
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
            <span>{link.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
