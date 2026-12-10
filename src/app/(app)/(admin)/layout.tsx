import { Suspense } from "react";
import { requireUser } from "@/lib/dal";
import { SETTINGS_TABS, allowed } from "@/lib/nav";
import { SectionTabs } from "@/components/section-tabs";

// Settings hub: staff, roles, company, WhatsApp, integrations, backups and logs.
export default async function SettingsLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  const tabs = SETTINGS_TABS.filter((t) => allowed(user.permissions, t.perm)).map(({ href, label }) => ({ href, label }));
  return (
    <>
      <h1 className="mb-4 text-2xl font-bold tracking-tight">Settings</h1>
      <Suspense fallback={<div className="mb-5 h-10 border-b border-neutral-200" />}><SectionTabs tabs={tabs} label="Settings" /></Suspense>
      {children}
    </>
  );
}
