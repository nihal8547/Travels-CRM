import { Suspense } from "react";
import { requireUser } from "@/lib/dal";
import { MONEY_TABS, allowed } from "@/lib/nav";
import { SectionTabs } from "@/components/section-tabs";

// Money hub: payments, what customers owe, what we owe, expenses, profit and commissions in one place.
export default async function MoneyLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  const tabs = MONEY_TABS.filter((t) => allowed(user.permissions, t.perm)).map(({ href, label }) => ({ href, label }));
  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight">Money</h1>
      <p className="mb-4 mt-1 text-sm text-neutral-500">Money in, money out, what is owed and what you earn</p>
      <Suspense fallback={<div className="mb-5 h-10 border-b border-neutral-200" />}><SectionTabs tabs={tabs} label="Money" /></Suspense>
      {children}
    </>
  );
}
