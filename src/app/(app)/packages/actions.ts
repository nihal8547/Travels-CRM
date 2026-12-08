"use server";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/dal";
import { query } from "@/lib/db";
import { str, num, oneOf, id, errorMessage, type ActionState } from "@/lib/forms";
import { logActivity, userActor } from "@/lib/audit";

export async function addPackage(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requirePermission("packages.edit");
  try {
    await query("INSERT INTO ops.packages (name, destination, days, price, cost, description) VALUES ($1,$2,$3,$4,$5,$6)", [
      str(fd, "name", { required: true, max: 120 }), str(fd, "destination", { required: true, max: 120 }),
      num(fd, "days", { min: 1 }) ?? 1, num(fd, "price", { required: true, min: 0 }), num(fd, "cost", { min: 0 }) ?? 0, str(fd, "description")]);
    logActivity(userActor(user), "create", "package", null, `Added package ${fd.get("name")} (price ${fd.get("price")})`);
    revalidatePath("/packages");
    return { ok: "Package added." };
  } catch (e) { return { error: errorMessage(e) }; }
}

export async function togglePackage(fd: FormData) {
  const user = await requirePermission("packages.edit");
  const pid = id(fd.get("id"));
  const row = await query<{ name: string; active: boolean }>("UPDATE ops.packages SET active = NOT active WHERE id = $1 RETURNING name, active", [pid]);
  if (row[0]) logActivity(userActor(user), "update", "package", pid, `Package ${row[0].name} ${row[0].active ? "activated" : "hidden"}`);
  revalidatePath("/packages");
}

const VENDOR_TYPES = ["hotel", "airline", "transport", "visa", "guide", "other"] as const;
export async function addVendor(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requirePermission("vendors.edit");
  try {
    await query("INSERT INTO ops.vendors (name, type, contact, phone, email, notes) VALUES ($1,$2,$3,$4,$5,$6)", [
      str(fd, "name", { required: true, max: 120 }), oneOf(fd, "type", VENDOR_TYPES), str(fd, "contact", { max: 120 }),
      str(fd, "phone", { max: 30 }), str(fd, "email", { max: 120 }), str(fd, "notes")]);
    logActivity(userActor(user), "create", "vendor", null, `Added vendor ${fd.get("name")}`);
    revalidatePath("/vendors");
    return { ok: "Vendor added." };
  } catch (e) { return { error: errorMessage(e) }; }
}
