import type { Permission } from "./permissions";

// One place for the app's navigation: the sidebar, the phone bottom bar, the
// "+ New" menu and the Money / Settings tabs all read from here.
export type NavItem = { href: string; label: string; icon: string; perm: Permission | Permission[] };
export type NavSection = { title?: string; items: NavItem[] };

export const allowed = (perms: readonly Permission[], p: Permission | Permission[]) =>
  (Array.isArray(p) ? p : [p]).some((x) => perms.includes(x));

// Money and Settings are hubs: one sidebar link, then tabs inside.
export const MONEY_TABS: NavItem[] = [
  { href: "/payments", label: "Payments", icon: "▭", perm: "payments.view" },
  { href: "/accounts/receivables", label: "Customers owe", icon: "", perm: "accounts.view" },
  { href: "/accounts/payables", label: "We owe", icon: "", perm: "accounts.view" },
  { href: "/accounts/expenses", label: "Office expenses", icon: "", perm: "accounts.view" },
  { href: "/expenses", label: "Trip profit", icon: "", perm: "expenses.view" },
  { href: "/accounts", label: "Profit & loss", icon: "", perm: "accounts.view" },
  { href: "/accounts/revenue", label: "Income by month", icon: "", perm: "accounts.view" },
  { href: "/commissions", label: "Commissions", icon: "", perm: ["commissions.view", "commissions.manage"] },
];

export const SETTINGS_TABS: NavItem[] = [
  { href: "/settings", label: "Staff", icon: "", perm: "staff.manage" },
  { href: "/settings/roles", label: "Roles", icon: "", perm: "roles.manage" },
  { href: "/settings/company", label: "Company", icon: "", perm: "company.manage" },
  { href: "/settings/whatsapp", label: "WhatsApp & alerts", icon: "", perm: "whatsapp.manage" },
  { href: "/settings/templates", label: "Message templates", icon: "", perm: "templates.manage" },
  { href: "/notifications", label: "Message log", icon: "", perm: "notifications.view" },
  { href: "/settings/integrations", label: "Integrations", icon: "", perm: "integrations.manage" },
  { href: "/settings/data", label: "Backup & export", icon: "", perm: ["backup.manage", "data.export"] },
  { href: "/activity", label: "Activity log", icon: "", perm: "audit.view" },
];

export const firstAllowed = (perms: readonly Permission[], tabs: NavItem[]) => tabs.find((t) => allowed(perms, t.perm));

// The sidebar. "Money" points at the first money tab this person may open.
export function sidebarSections(perms: readonly Permission[]): NavSection[] {
  const money = firstAllowed(perms, MONEY_TABS);
  const sections: NavSection[] = [
    { items: [
      { href: "/", label: "My day", icon: "◎", perm: "dashboard.view" },
      { href: "/enquiries", label: "Leads", icon: "✉", perm: "enquiries.view" },
      { href: "/bookings", label: "Trips", icon: "▤", perm: "bookings.view" },
      { href: "/customers", label: "Customers", icon: "◉", perm: "customers.view" },
      { href: "/operations", label: "Calendar", icon: "▦", perm: "operations.view" },
    ] },
    { title: "Work", items: [
      { href: "/visas", label: "Visas", icon: "⎘", perm: "visas.view" },
      { href: "/documents", label: "Documents", icon: "▧", perm: "documents.view" },
      { href: "/quotations", label: "Quotations", icon: "▢", perm: "quotations.view" },
    ] },
    { title: "Money", items: [
      ...(money ? [{ href: money.href, label: "Money", icon: "▭", perm: money.perm }] : []),
      { href: "/reports", label: "Reports", icon: "▥", perm: "reports.view" },
    ] },
    { title: "Library", items: [
      { href: "/vendors", label: "Suppliers", icon: "▣", perm: "vendors.view" },
      { href: "/packages", label: "Packages & prices", icon: "◇", perm: "packages.view" },
    ] },
  ];
  return sections
    .map((s) => ({ ...s, items: s.items.filter((i) => allowed(perms, i.perm)) }))
    .filter((s) => s.items.length > 0);
}

// Which sidebar link is "current" for a path. Hub pages light up their hub link.
export function activeHref(path: string, perms: readonly Permission[]): string | null {
  if (MONEY_TABS.some((t) => path === t.href || path.startsWith(t.href + "/"))) return firstAllowed(perms, MONEY_TABS)?.href ?? null;
  if (SETTINGS_TABS.some((t) => path === t.href || path.startsWith(t.href + "/"))) return "#settings";
  if (path === "/") return "/";
  const all = sidebarSections(perms).flatMap((s) => s.items).filter((i) => i.href !== "/");
  return all.find((i) => path === i.href || path.startsWith(i.href + "/"))?.href ?? null;
}

export const NEW_MENU: NavItem[] = [
  { href: "/enquiries/new", label: "New lead", icon: "✉", perm: "enquiries.edit" },
  { href: "/visas/new", label: "New visa application", icon: "⎘", perm: "visas.edit" },
  { href: "/operations?view=day", label: "New task", icon: "◷", perm: "operations.edit" },
  { href: "/accounts/expenses", label: "Office expense", icon: "▭", perm: "accounts.edit" },
  { href: "/vendors", label: "New supplier", icon: "▣", perm: "vendors.edit" },
];
