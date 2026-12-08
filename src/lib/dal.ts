import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { decrypt, SESSION_COOKIE } from "./token";
import { queryOne } from "./db";
import { isPermission, type Permission } from "./permissions";

export type CurrentUser = { id: number; name: string; email: string; roleId: number; roleName: string; permissions: Permission[] };

// cache() makes this run once per request, so the layout, the page and every
// server action share one session check and one database lookup.
// Permissions come from the database on every request, so a role change or a
// disabled account takes effect immediately.
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const session = await decrypt((await cookies()).get(SESSION_COOKIE)?.value);
  if (!session) return null;
  // Only safe columns are selected: the password hash never leaves the database layer.
  const user = await queryOne<{ id: string; name: string; email: string; role_id: string; role_name: string; permissions: string[] }>(
    `SELECT u.id, u.name, u.email, u.role_id, r.name AS role_name, r.permissions
       FROM auth.users u JOIN auth.roles r ON r.id = u.role_id
      WHERE u.id = $1 AND u.active`,
    [session.uid],
  );
  if (!user) return null;
  return {
    id: Number(user.id), name: user.name, email: user.email, roleId: Number(user.role_id), roleName: user.role_name,
    permissions: user.permissions.filter(isPermission),
  };
});

export function can(user: CurrentUser, p: Permission) {
  return user.permissions.includes(p);
}

export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

export async function requirePermission(p: Permission): Promise<CurrentUser> {
  const user = await requireUser();
  if (!can(user, p)) redirect("/no-access");
  return user;
}
