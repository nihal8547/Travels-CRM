import Link from "next/link";
import type { ReactNode } from "react";
import { BackButton } from "./back-button";

// `sub` is for pages inside a hub (Money, Settings) whose layout already shows the big title.
export function PageHeader({ title, subtitle, action, back, sub }: { title: string; subtitle?: string; action?: ReactNode; back?: { href: string; label: string }; sub?: boolean }) {
  const H = sub ? "h2" : "h1";
  return (
    <div className={`${sub ? "mb-4" : "mb-6"} flex flex-wrap items-end justify-between gap-4`}>
      <div className="min-w-0">
        {back && <div><BackButton href={back.href} label={back.label} /></div>}
        <H className={sub ? "text-lg font-semibold" : "text-2xl font-bold tracking-tight"}>{title}</H>
        {subtitle && <p className="mt-1 text-sm text-neutral-500">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

const badgeStyles: Record<string, string> = {
  new: "border border-neutral-950 bg-white text-neutral-950",
  follow_up: "border border-neutral-300 bg-neutral-100 text-neutral-700",
  paid: "border border-neutral-950 bg-neutral-950 text-white",
  booked: "border border-neutral-950 bg-neutral-950 text-white",
  confirmed: "border border-neutral-950 bg-neutral-950 text-white",
  completed: "border border-neutral-300 bg-neutral-100 text-neutral-700",
  cancelled: "border border-neutral-200 bg-white text-neutral-400 line-through",
  pending: "border border-neutral-950 bg-white text-neutral-950",
  done: "border border-neutral-300 bg-neutral-100 text-neutral-500",
  sent: "border border-neutral-950 bg-neutral-950 text-white",
  failed: "border border-neutral-950 bg-white text-neutral-950",
  skipped: "border border-neutral-200 bg-white text-neutral-400",
  draft: "border border-neutral-300 bg-neutral-100 text-neutral-700",
  approved: "border border-neutral-950 bg-neutral-950 text-white",
  rejected: "border border-neutral-200 bg-white text-neutral-400 line-through",
  admin: "border border-neutral-950 bg-neutral-950 text-white",
  staff: "border border-neutral-300 bg-neutral-100 text-neutral-700",
  documents_pending: "border border-neutral-950 bg-white text-neutral-950",
  submitted: "border border-neutral-300 bg-neutral-100 text-neutral-700",
};

export function Badge({ value }: { value: string }) {
  const text = (value === "follow_up" ? "follow-up" : value.replace(/_/g, " ")).replace(/^\w/, (c) => c.toUpperCase());
  return (
    <span className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${badgeStyles[value] ?? badgeStyles.draft}`}>
      {text}
    </span>
  );
}

export function Card({ title, action, children, className = "" }: { title?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card p-5 ${className}`}>
      {(title || action) && (
        <div className="mb-3 flex items-center justify-between">
          {title && <h2 className="text-[15px] font-semibold">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function Stat({ label, value, note }: { label: string; value: string | number; note?: string }) {
  return (
    <div className="card p-5">
      <p className="text-sm text-neutral-500">{label}</p>
      <p className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">{value}</p>
      {note && <p className="mt-1 text-xs text-neutral-500">{note}</p>}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-8 text-center text-sm text-neutral-400">{children}</p>;
}

export function TextLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="text-xs font-semibold text-neutral-950 hover:underline">
      {children}
    </Link>
  );
}

// A short plain-language explanation shown under a number or a heading.
export function Tip({ children }: { children: ReactNode }) {
  return <p className="mt-2 rounded-lg bg-neutral-50 px-3 py-2 text-xs text-neutral-600"><span className="mr-1 font-semibold">ⓘ</span>{children}</p>;
}

// A warning line (black border), used for things that need attention.
export function Warning({ children }: { children: ReactNode }) {
  return <div className="mb-4 rounded-xl border-2 border-neutral-950 bg-white px-4 py-3 text-sm">{children}</div>;
}
