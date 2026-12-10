"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

// Tabs for a hub page (Money, Settings). Keeps the chosen date range when switching.
export function SectionTabs({ tabs, label }: { tabs: { href: string; label: string }[]; label: string }) {
  const path = usePathname();
  const sp = useSearchParams();
  const keep = new URLSearchParams();
  for (const k of ["from", "to"]) { const v = sp.get(k); if (v) keep.set(k, v); }
  const qs = keep.toString() ? `?${keep}` : "";
  return (
    <nav className="-mx-4 mb-5 overflow-x-auto border-b border-neutral-200 px-4 lg:mx-0 lg:px-0" aria-label={label}>
      <div className="flex w-max gap-1">
        {tabs.map(({ href, label: text }) => {
          const on = path === href;
          return (
            <Link key={href} href={href + qs} aria-current={on ? "page" : undefined}
              className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm ${on ? "border-neutral-950 font-semibold" : "border-transparent text-neutral-500 hover:text-neutral-950"}`}>
              {text}
            </Link>);
        })}
      </div>
    </nav>
  );
}
