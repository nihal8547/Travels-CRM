"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

type Item = { href: string; label: string; icon: string; hint?: string; adminOnly?: boolean };
const groups: { title?: string; items: Item[] }[] = [
  { items: [
    { href: "/", label: "Dashboard", icon: "▦" },
    { href: "/enquiries", label: "Enquiries", icon: "✉" },
    { href: "/customers", label: "Customers", icon: "◉" },
    { href: "/bookings", label: "Bookings", icon: "▤" },
    { href: "/payments", label: "Payments", icon: "▭" },
  ] },
  { title: "Operations", items: [
    { href: "/operations", label: "Daily Operations", icon: "◷" },
    { href: "/packages", label: "Price Master", icon: "◇" },
    { href: "/vendors", label: "Vendors", icon: "▣" },
    { href: "/quotations", label: "Quotations", icon: "▢", hint: "optional" },
  ] },
  { title: "System", items: [
    { href: "/notifications", label: "Notifications", icon: "◔" },
    { href: "/reports", label: "Reports", icon: "▥" },
    { href: "/settings", label: "Settings", icon: "⚙", adminOnly: true },
  ] },
];

export function Sidebar({ role, newCount }: { role: "admin" | "staff"; newCount: number }) {
  const path = usePathname();
  const active = (href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(href + "/"));
  return (
    <nav className="sidebar-scroll flex-1 overflow-y-auto pr-1">
      {groups.map((g, i) => (
        <div key={i} className="mb-2">
          {g.title && <p className="mb-2 mt-4 px-3 text-[11px] uppercase tracking-wider text-neutral-500">{g.title}</p>}
          {g.items.filter((it) => !it.adminOnly || role === "admin").map((it) => (
            <Link
              key={it.href}
              href={it.href}
              className={`mb-1 flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm ${
                active(it.href) ? "bg-white font-semibold text-neutral-950" : "text-neutral-400 hover:bg-neutral-900 hover:text-white"
              }`}
            >
              <span className="w-4 text-center">{it.icon}</span>
              {it.label}
              {it.hint && <span className="ml-auto text-[10px] text-neutral-500">{it.hint}</span>}
              {it.href === "/enquiries" && newCount > 0 && (
                <span className={`ml-auto rounded-full px-2 text-[11px] font-bold ${active(it.href) ? "bg-neutral-950 text-white" : "bg-white text-neutral-950"}`}>{newCount}</span>
              )}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}
