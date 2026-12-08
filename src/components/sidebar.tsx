"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import type { Permission } from "@/lib/permissions";

type Item = { href: string; label: string; icon: string; hint?: string; perm: Permission | Permission[] };
type Group = { key: string; title: string; icon: string; items: Item[] };

const top: Item = { href: "/", label: "Dashboard", icon: "▦", perm: "dashboard.view" };
const groups: Group[] = [
  { key: "sales", title: "Sales", icon: "✉", items: [
    { href: "/enquiries", label: "Enquiries", icon: "✉", perm: "enquiries.view" },
    { href: "/customers", label: "Customers", icon: "◉", perm: "customers.view" },
    { href: "/quotations", label: "Quotations", icon: "▢", hint: "optional", perm: "quotations.view" },
  ] },
  { key: "ops", title: "Operations", icon: "◷", items: [
    { href: "/bookings", label: "Bookings", icon: "▤", perm: "bookings.view" },
    { href: "/operations", label: "Daily Operations", icon: "◷", perm: "operations.view" },
    { href: "/visas", label: "Visas", icon: "⎘", perm: "visas.view" },
    { href: "/documents", label: "Documents", icon: "▧", perm: "documents.view" },
    { href: "/vendors", label: "Vendors", icon: "▣", perm: "vendors.view" },
    { href: "/packages", label: "Price Master", icon: "◇", perm: "packages.view" },
  ] },
  { key: "finance", title: "Finance", icon: "▭", items: [
    { href: "/accounts", label: "Accounts", icon: "◫", perm: "accounts.view" },
    { href: "/payments", label: "Payments", icon: "▭", perm: "payments.view" },
    { href: "/expenses", label: "Expenses & Profit", icon: "±", perm: "expenses.view" },
    { href: "/commissions", label: "Commissions", icon: "%", perm: ["commissions.view", "commissions.manage"] },
  ] },
  { key: "reports", title: "Reports", icon: "▥", items: [
    { href: "/reports", label: "Reports", icon: "▥", perm: "reports.view" },
    { href: "/activity", label: "Activity Log", icon: "≡", perm: "audit.view" },
    { href: "/notifications", label: "Notifications", icon: "◔", perm: "notifications.view" },
  ] },
  { key: "settings", title: "Settings", icon: "⚙", items: [
    { href: "/settings", label: "Staff", icon: "◎", perm: "staff.manage" },
    { href: "/settings/roles", label: "Roles & Permissions", icon: "⚿", perm: "roles.manage" },
    { href: "/settings/whatsapp", label: "WhatsApp & Alerts", icon: "✆", perm: "whatsapp.manage" },
    { href: "/settings/templates", label: "Message Templates", icon: "✎", perm: "templates.manage" },
    { href: "/settings/company", label: "Company", icon: "⌂", perm: "company.manage" },
    { href: "/settings/integrations", label: "Integrations", icon: "⇄", perm: "integrations.manage" },
    { href: "/settings/data", label: "Backup & Export", icon: "⇩", perm: ["backup.manage", "data.export"] },
  ] },
];

// Which groups are open is kept in localStorage, so it survives page loads.
const KEY = "td.sidebar";
const EVENT = "td-sidebar";
type OpenMap = Record<string, boolean>;
function subscribe(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(EVENT, cb);
  return () => { window.removeEventListener("storage", cb); window.removeEventListener(EVENT, cb); };
}
const readRaw = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
function parse(raw: string | null): OpenMap {
  try { const v = raw ? JSON.parse(raw) : {}; return v && typeof v === "object" ? v : {}; } catch { return {}; }
}
function write(next: OpenMap) {
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private mode */ }
  window.dispatchEvent(new Event(EVENT));
}

export function Sidebar({ permissions, newCount }: { permissions: Permission[]; newCount: number }) {
  const path = usePathname();
  const raw = useSyncExternalStore(subscribe, readRaw, () => null);
  const stored = parse(raw);
  const allowed = (it: Item) => (Array.isArray(it.perm) ? it.perm : [it.perm]).some((p) => permissions.includes(p));
  const active = (href: string) =>
    href === "/" || href === "/settings" ? path === href : path === href || path.startsWith(href + "/");
  const visible = groups.map((g) => ({ ...g, items: g.items.filter(allowed) })).filter((g) => g.items.length > 0);
  const activeGroup = visible.find((g) => g.items.some((it) => active(it.href)))?.key;

  // Opening a page always opens its group.
  useEffect(() => {
    if (activeGroup && parse(readRaw())[activeGroup] === false) write({ ...parse(readRaw()), [activeGroup]: true });
  }, [activeGroup]);

  const isOpen = (key: string) => stored[key] ?? key === activeGroup;
  const toggle = (key: string) => write({ ...parse(readRaw()), [key]: !isOpen(key) });

  const link = (it: Item) => (
    <Link
      key={it.href}
      href={it.href}
      aria-current={active(it.href) ? "page" : undefined}
      className={`mb-0.5 flex items-center gap-3 rounded-lg px-3 py-2 text-sm ${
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
  );

  return (
    <nav className="sidebar-scroll flex-1 overflow-y-auto pr-1" aria-label="Main">
      {allowed(top) && <div className="mb-2">{link(top)}</div>}
      {visible.map((g) => {
        const open = isOpen(g.key);
        const showCount = !open && g.key === "sales" && newCount > 0 && g.items.some((it) => it.href === "/enquiries");
        return (
          <div key={g.key} className="mb-1">
            <button
              type="button"
              onClick={() => toggle(g.key)}
              aria-expanded={open}
              aria-controls={`nav-${g.key}`}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-[13px] font-semibold ${
                g.key === activeGroup ? "text-white" : "text-neutral-300"
              } hover:bg-neutral-900`}
            >
              <span className="w-4 text-center text-neutral-500">{g.icon}</span>
              <span className="flex-1">{g.title}</span>
              {showCount && <span className="rounded-full bg-white px-2 text-[11px] font-bold text-neutral-950">{newCount}</span>}
              <span className={`text-[10px] text-neutral-500 transition-transform ${open ? "rotate-90" : ""}`} aria-hidden>▶</span>
            </button>
            {open && (
              <div id={`nav-${g.key}`} className="ml-3 mt-0.5 border-l border-neutral-800 pl-2">
                {g.items.map(link)}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}
