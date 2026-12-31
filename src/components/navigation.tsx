"use client";
import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";

const iconProps = {
  width: "1em",
  height: "1em",
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  className: "inline-block align-middle",
} as const;

function ListTodo() {
  return (
    <svg {...iconProps}>
      <rect x="3" y="5" width="6" height="6" rx="1" />
      <path d="m3 17 2 2 4-4M13 6h8M13 12h8M13 18h8" />
    </svg>
  );
}

function BirthdayCake() {
  return (
    <svg {...iconProps}>
      <path d="M5 10V7m7 3V7m7 3V7M5 4V3m7 1V3m7 1V3" />
      <rect x="3" y="10" width="18" height="11" rx="2" />
      <path d="M3 15q2.25 3 4.5 0t4.5 0 4.5 0 4.5 0" />
    </svg>
  );
}

const links = [
  { href: "/studio", label: "Today", icon: "◷" },
  { href: "/studio/orders", label: "Orders", icon: <BirthdayCake /> },
  { href: "/studio/calendar", label: "Calendar", icon: "◫" },
  { href: "/studio/tasks", label: "Tasks", icon: <ListTodo /> },
];
const navigationLinks = [...links, { href: "/studio/payments", label: "Payments", icon: "₹" }];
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

export function isStudioTab(path: string) {
  return links.some(link => link.href === path);
}

// The four list routes mount the same screen switcher. Keep Next routing
// for detail pages, modified clicks and navigation outside that group.
export function navigateTab(event: { preventDefault(): void }, href: string) {
  if (!isStudioTab(location.pathname) || !isStudioTab(href)) return;
  event.preventDefault();
  if (location.pathname + location.search === href) return;
  window.history.pushState(null, "", href);
  window.scrollTo(0, 0);
}

export default function Navigation() {
  const path = usePathname();
  return (
    <nav className="navigation" aria-label="Studio navigation">
      {navigationLinks.map((link) => {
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
            prefetch={isStudioTab(link.href) ? false : undefined}
            onNavigate={(event) => navigateTab(event, link.href)}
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
