"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

const TABS = [
  ["/accounts", "Summary"],
  ["/accounts/revenue", "Money received"],
  ["/accounts/expenses", "Office expenses"],
  ["/accounts/receivables", "To receive"],
  ["/accounts/payables", "To pay"],
] as const;

// Tabs keep the chosen date range when switching.
export function AccountsTabs() {
  const path = usePathname();
  const sp = useSearchParams();
  const keep = new URLSearchParams();
  for (const k of ["from", "to"]) { const v = sp.get(k); if (v) keep.set(k, v); }
  const qs = keep.toString() ? `?${keep}` : "";
  return (
    <nav className="mb-5 flex flex-wrap gap-1 border-b border-neutral-200" aria-label="Accounts">
      {TABS.map(([href, text]) => {
        const on = path === href;
        return (
          <Link key={href} href={href + qs} aria-current={on ? "page" : undefined}
            className={`-mb-px border-b-2 px-4 py-2 text-sm ${on ? "border-neutral-950 font-semibold" : "border-transparent text-neutral-500 hover:text-neutral-950"}`}>
            {text}
          </Link>);
      })}
    </nav>
  );
}
