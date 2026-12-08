import { Suspense } from "react";
import { requirePermission } from "@/lib/dal";
import { AccountsTabs } from "@/components/accounts-tabs";

export default async function AccountsLayout({ children }: LayoutProps<"/accounts">) {
  await requirePermission("accounts.view");
  return (
    <>
      <div className="mb-1">
        <h1 className="text-2xl font-bold tracking-tight">Accounts</h1>
        <p className="mt-1 text-sm text-neutral-500">Revenue, expenses, money to receive and to pay, and profit</p>
      </div>
      <Suspense fallback={<div className="mb-5 h-10 border-b border-neutral-200" />}><AccountsTabs /></Suspense>
      {children}
    </>
  );
}
