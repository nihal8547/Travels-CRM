"use server";
import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/dal";
import { query } from "@/lib/db";
import { runReminders } from "@/lib/reminders";
import { str, oneOf, id, errorMessage, type ActionState } from "@/lib/forms";

export async function addUser(_: ActionState, fd: FormData): Promise<ActionState> {
  await requireAdmin();
  try {
    const password = str(fd, "password", { required: true, max: 200 })!;
    if (password.length < 8) return { error: "Password must be at least 8 characters." };
    await query("INSERT INTO auth.users (name, email, password_hash, role) VALUES ($1,$2,$3,$4)", [
      str(fd, "name", { required: true, max: 120 }), str(fd, "email", { required: true, max: 120 })!.toLowerCase(),
      await bcrypt.hash(password, 12), oneOf(fd, "role", ["admin", "staff"] as const, "staff")]);
    revalidatePath("/settings");
    return { ok: "User added." };
  } catch (e) { return { error: errorMessage(e) }; }
}

export async function toggleUser(fd: FormData) {
  const me = await requireAdmin();
  const uid = id(fd.get("id"));
  if (uid === me.id) return; // can't lock yourself out
  await query("UPDATE auth.users SET active = NOT active WHERE id = $1", [uid]);
  revalidatePath("/settings");
}

export async function saveTemplate(_: ActionState, fd: FormData): Promise<ActionState> {
  await requireAdmin();
  try {
    const event = oneOf(fd, "event", ["enquiry_received", "payment_received", "trip_reminder", "passport_expiry"] as const);
    await query("UPDATE notify.settings SET template = $2, enabled = $3 WHERE event = $1", [
      event, str(fd, "template", { required: true, max: 1000 }), fd.get("enabled") === "on"]);
    revalidatePath("/settings");
    return { ok: "Saved." };
  } catch (e) { return { error: errorMessage(e) }; }
}

export async function runRemindersNow(): Promise<ActionState> {
  await requireAdmin();
  try {
    const r = await runReminders();
    revalidatePath("/notifications");
    return { ok: `Checked: ${r.trips} trip reminder(s), ${r.passports} passport reminder(s).` };
  } catch (e) { return { error: errorMessage(e) }; }
}
