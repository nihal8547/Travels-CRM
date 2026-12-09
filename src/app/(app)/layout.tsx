import { requireUser, can } from "@/lib/dal";
import { queryOne } from "@/lib/db";
import { Sidebar } from "@/components/sidebar";
import { logout } from "@/app/login/actions";
import { NavTracker } from "@/components/back-button";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  const counts = can(user, "enquiries.view")
    ? await queryOne<{ n: number }>("SELECT count(*)::int AS n FROM crm.enquiries WHERE status = 'new'")
    : null;
  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 flex h-screen w-60 shrink-0 flex-col bg-neutral-950 px-4 py-6">
        <div className="mb-8 flex items-center gap-3 px-2 text-xl font-bold text-white">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white text-neutral-950">✈</span>
          TravelDesk
        </div>
        <Sidebar permissions={user.permissions} newCount={counts?.n ?? 0} />
        <div className="mt-4 flex items-center gap-3 rounded-xl bg-neutral-900 p-3 text-sm">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white font-bold text-neutral-950">
            {user.name.charAt(0).toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold text-white">{user.name}</p>
            <p className="truncate text-xs text-neutral-400">{user.roleName}</p>
          </div>
          <form action={logout}>
            <button className="text-xs text-neutral-400 hover:text-white" title="Sign out">Sign out</button>
          </form>
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-8 py-6"><NavTracker />{children}</main>
    </div>
  );
}
