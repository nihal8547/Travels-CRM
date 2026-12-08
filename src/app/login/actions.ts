"use server";
import bcrypt from "bcryptjs";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { queryOne } from "@/lib/db";
import { createSession, deleteSession } from "@/lib/session";
import { tooManyAttempts, clearAttempts } from "@/lib/rate-limit";
import type { ActionState } from "@/lib/forms";
import { logActivity } from "@/lib/audit";

// Used when the email is unknown, so a wrong email and a wrong password take
// the same time and give the same message.
const DUMMY_HASH = "$2b$12$ol5ddFKtEG0zeRgRIIOiIutskbJNSd8PAZKi3YJzjrATS879C6Oga";

export async function login(_: ActionState, fd: FormData): Promise<ActionState> {
  const email = String(fd.get("email") ?? "").trim().toLowerCase().slice(0, 200);
  const password = String(fd.get("password") ?? "").slice(0, 200);
  if (!email || !password) return { error: "Enter your email and password." };

  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const key = `${ip}|${email}`;
  // Two limits: per IP+email, and per email alone (the IP header can be faked).
  if (tooManyAttempts(key) || tooManyAttempts(`email|${email}`, 20)) return { error: "Too many attempts. Try again in 15 minutes." };

  const user = await queryOne<{ id: string; name: string; password_hash: string }>(
    "SELECT id, name, password_hash FROM auth.users WHERE email = $1 AND active",
    [email],
  );
  const ok = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH);
  if (!user || !ok) return { error: "Email or password is incorrect." };

  clearAttempts(key);
  clearAttempts(`email|${email}`);
  await createSession({ uid: Number(user.id) });
  logActivity({ userId: Number(user.id), name: user.name }, "login", "user", Number(user.id), `${user.name} signed in`);
  redirect("/");
}

export async function logout() {
  await deleteSession();
  redirect("/login");
}
