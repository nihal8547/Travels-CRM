import { requireUser, can } from "@/lib/dal";
import { queryOne } from "@/lib/db";
import { AppShell } from "@/components/sidebar";
import { logout } from "@/app/login/actions";
import { NavTracker } from "@/components/back-button";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  const counts = can(user, "enquiries.view")
    ? await queryOne<{ n: number }>("SELECT count(*)::int AS n FROM crm.enquiries WHERE status = 'new'")
    : null;
  const signOut = (
    <form action={logout}>
      <button className="text-xs text-neutral-400 hover:text-white" title="Sign out">Sign out</button>
    </form>
  );
  return (
    <AppShell permissions={user.permissions} newCount={counts?.n ?? 0} user={{ name: user.name, roleName: user.roleName }} signOut={signOut}>
      <NavTracker />{children}
    </AppShell>
  );
}
