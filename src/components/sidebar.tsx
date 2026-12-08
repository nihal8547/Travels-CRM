"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { Permission } from "@/lib/permissions";

type Item = { href: string; label: string; icon: string; hint?: string; perm: Permission };
const groups: { title?: string; items: Item[] }[] = [
  { items: [
    { href: "/", label: "Dashboard", icon: "▦", perm: "dashboard.view" },
    { href: "/enquiries", label: "Enquiries", icon: "✉", perm: "enquiries.view" },
    { href: "/customers", label: "Customers", icon: "◉", perm: "customers.view" },
    { href: "/bookings", label: "Bookings", icon: "▤", perm: "bookings.view" },
    { href: "/payments", label: "Payments", icon: "▭", perm: "payments.view" },
  ] },
  { title: "Operations", items: [
    { href: "/operations", label: "Daily Operations", icon: "◷", perm: "operations.view" },
    { href: "/packages", label: "Price Master", icon: "◇", perm: "packages.view" },
    { href: "/vendors", label: "Vendors", icon: "▣", perm: "vendors.view" },
    { href: "/quotations", label: "Quotations", icon: "▢", hint: "optional", perm: "quotations.view" },
  ] },
  { title: "System", items: [
    { href: "/notifications", label: "Notifications", icon: "◔", perm: "notifications.view" },
    { href: "/reports", label: "Reports", icon: "▥", perm: "reports.view" },
  ] },
  { title: "Settings", items: [
    { href: "/settings", label: "Staff", icon: "◎", perm: "staff.manage" },
    { href: "/settings/roles", label: "Roles & Permissions", icon: "⚿", perm: "roles.manage" },
    { href: "/settings/whatsapp", label: "WhatsApp & Alerts", icon: "✆", perm: "whatsapp.manage" },
    { href: "/settings/templates", label: "Message Templates", icon: "✎", perm: "templates.manage" },
    { href: "/settings/integrations", label: "Integrations", icon: "⇄", perm: "integrations.manage" },
  ] },
];

export function Sidebar({ permissions, newCount }: { permissions: Permission[]; newCount: number }) {
  const path = usePathname();
  const active = (href: string) =>
    href === "/" || href === "/settings" ? path === href : path === href || path.startsWith(href + "/");
  return (
    <nav className="sidebar-scroll flex-1 overflow-y-auto pr-1">
      {groups.map((g, i) => {
        const items = g.items.filter((it) => permissions.includes(it.perm));
        if (items.length === 0) return null;
        return (
          <div key={i} className="mb-2">
            {g.title && <p className="mb-2 mt-4 px-3 text-[11px] uppercase tracking-wider text-neutral-500">{g.title}</p>}
            {items.map((it) => (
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
        );
      })}
    </nav>
  );
}
