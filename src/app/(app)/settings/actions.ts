"use server";
import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { requirePermission, type CurrentUser } from "@/lib/dal";
import { query, queryOne } from "@/lib/db";
import { runReminders } from "@/lib/reminders";
import { isPermission } from "@/lib/permissions";
import { str, oneOf, id, errorMessage, FormError, type ActionState } from "@/lib/forms";
import { logActivity, userActor } from "@/lib/audit";

// A user may only hand out roles that are not stronger than their own role,
// so nobody can give themselves (or a friend) more access than they have.
async function assignableRole(actor: CurrentUser, roleId: number) {
  const role = await queryOne<{ permissions: string[] }>("SELECT permissions FROM auth.roles WHERE id = $1", [roleId]);
  if (!role) throw new FormError("Role not found.");
  if (!role.permissions.every((p) => (actor.permissions as string[]).includes(p))) {
    throw new FormError("You can't give a role with more access than your own.");
  }
}

export async function addUser(_: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requirePermission("staff.manage");
  try {
    const password = str(fd, "password", { required: true, max: 200 })!;
    if (password.length < 8) return { error: "Password must be at least 8 characters." };
    const roleId = id(fd.get("role_id"));
    await assignableRole(me, roleId);
    await query("INSERT INTO auth.users (name, email, password_hash, role_id) VALUES ($1,$2,$3,$4)", [
      str(fd, "name", { required: true, max: 120 }), str(fd, "email", { required: true, max: 120 })!.toLowerCase(),
      await bcrypt.hash(password, 12), roleId]);
    logActivity(userActor(me), "create", "user", null, `Added staff ${fd.get("name")} (${String(fd.get("email")).toLowerCase()})`);
    revalidatePath("/settings");
    return { ok: "User added." };
  } catch (e) { return { error: errorMessage(e) }; }
}

export async function changeUserRole(_: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requirePermission("staff.manage");
  try {
    const uid = id(fd.get("id"));
    if (uid === me.id) return { error: "You can't change your own role." };
    const roleId = id(fd.get("role_id"));
    await assignableRole(me, roleId);
    // The user being changed must not currently have more access than the actor either.
    const current = await queryOne<{ permissions: string[] }>(
      "SELECT r.permissions FROM auth.users u JOIN auth.roles r ON r.id = u.role_id WHERE u.id = $1", [uid]);
    if (!current) return { error: "User not found." };
    if (!current.permissions.every((p) => (me.permissions as string[]).includes(p))) return { error: "This user has more access than you." };
    await query("UPDATE auth.users SET role_id = $2 WHERE id = $1", [uid, roleId]);
    logActivity(userActor(me), "update", "user", uid, `Changed role of staff #${uid}`, { role_id: roleId });
    revalidatePath("/settings");
    return { ok: "Role changed." };
  } catch (e) { return { error: errorMessage(e) }; }
}

export async function toggleUser(fd: FormData) {
  const me = await requirePermission("staff.manage");
  const uid = id(fd.get("id"));
  if (uid === me.id) return; // can't lock yourself out
  const rows = await query<{ name: string; active: boolean }>(
    `UPDATE auth.users u SET active = NOT u.active FROM auth.roles r
      WHERE u.id = $1 AND r.id = u.role_id AND r.permissions <@ $2::text[] RETURNING u.name, u.active`, [uid, me.permissions]);
  if (rows[0]) logActivity(userActor(me), "update", "user", uid, `${rows[0].active ? "Enabled" : "Disabled"} staff ${rows[0].name}`);
  revalidatePath("/settings");
}

export async function saveTemplate(_: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requirePermission("templates.manage");
  try {
    const event = oneOf(fd, "event", ["enquiry_received", "payment_received", "trip_reminder", "passport_expiry"] as const);
    await query("UPDATE notify.settings SET template = $2, enabled = $3 WHERE event = $1", [
      event, str(fd, "template", { required: true, max: 1000 }), fd.get("enabled") === "on"]);
    logActivity(userActor(me), "update", "template", null, `Edited message template "${event}"`);
    revalidatePath("/settings/templates");
    return { ok: "Saved." };
  } catch (e) { return { error: errorMessage(e) }; }
}

export async function runRemindersNow(): Promise<ActionState> {
  await requirePermission("notifications.run");
  try {
    const r = await runReminders();
    revalidatePath("/notifications");
    return { ok: `Checked: ${r.trips} trip reminder(s), ${r.passports} passport reminder(s).` };
  } catch (e) { return { error: errorMessage(e) }; }
}

// ---- Roles ----
function readPermissions(fd: FormData, me: CurrentUser) {
  const perms = [...new Set(fd.getAll("permissions").map(String).filter(isPermission))];
  const extra = perms.filter((p) => !me.permissions.includes(p));
  if (extra.length) throw new FormError("You can't give permissions you don't have yourself.");
  return perms;
}

export async function saveRole(_: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requirePermission("roles.manage");
  try {
    const name = str(fd, "name", { required: true, max: 60 })!;
    const description = str(fd, "description", { max: 200 });
    const perms = readPermissions(fd, me);
    const rawId = str(fd, "id");
    if (rawId) {
      const roleId = id(rawId);
      if (roleId === me.roleId) return { error: "You can't change your own role." };
      const row = await queryOne(
        `UPDATE auth.roles SET name = $2, description = $3, permissions = $4
          WHERE id = $1 AND NOT is_system AND permissions <@ $5::text[] RETURNING id`,
        [roleId, name, description, perms, me.permissions]);
      if (!row) return { error: "This role can't be changed." };
      logActivity(userActor(me), "update", "role", roleId, `Saved role "${name}"`, { permissions: perms });
      revalidatePath("/settings/roles");
      return { ok: "Role saved." };
    }
    await query("INSERT INTO auth.roles (name, description, permissions) VALUES ($1,$2,$3)", [name, description, perms]);
    logActivity(userActor(me), "create", "role", null, `Created role "${name}"`, { permissions: perms });
    revalidatePath("/settings/roles");
    return { ok: `Role "${name}" created.` };
  } catch (e) { return { error: errorMessage(e) }; }
}

export async function deleteRole(_: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requirePermission("roles.manage");
  try {
    const roleId = id(fd.get("id"));
    const inUse = await queryOne<{ n: number }>("SELECT count(*)::int AS n FROM auth.users WHERE role_id = $1", [roleId]);
    if (inUse && inUse.n > 0) return { error: `${inUse.n} staff member(s) still have this role. Give them another role first.` };
    const row = await queryOne("DELETE FROM auth.roles WHERE id = $1 AND NOT is_system AND permissions <@ $2::text[] RETURNING id", [roleId, me.permissions]);
    if (!row) return { error: "This role can't be deleted." };
    logActivity(userActor(me), "delete", "role", roleId, `Deleted role #${roleId}`);
    revalidatePath("/settings/roles");
    return { ok: "Role deleted." };
  } catch (e) { return { error: errorMessage(e) }; }
}
