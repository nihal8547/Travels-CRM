import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { decrypt, SESSION_COOKIE } from "./token";
import { queryOne } from "./db";

export type CurrentUser = { id: number; name: string; email: string; role: "admin" | "staff" };

// cache() makes this run once per request, so the layout, the page and every
// server action share one session check and one user lookup.
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const session = await decrypt((await cookies()).get(SESSION_COOKIE)?.value);
  if (!session) return null;
  // Only safe columns are selected: the password hash never leaves the database layer.
  const user = await queryOne<{ id: string; name: string; email: string; role: "admin" | "staff" }>(
    "SELECT id, name, email, role FROM auth.users WHERE id = $1 AND active",
    [session.uid],
  );
  return user ? { ...user, id: Number(user.id) } : null;
});

export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

export async function requireAdmin(): Promise<CurrentUser> {
  const user = await requireUser();
  if (user.role !== "admin") redirect("/");
  return user;
}
