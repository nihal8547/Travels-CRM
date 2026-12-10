"use server";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/dal";
import { query, queryOne } from "@/lib/db";
import { setConfig } from "@/lib/config";
import { num, oneOf, id, str, errorMessage, FormError, type ActionState } from "@/lib/forms";
import { logActivity, userActor } from "@/lib/audit";

export async function saveStaffCommission(_: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requirePermission("commissions.manage");
  try {
    const uid = id(fd.get("user_id"));
    if (uid === me.id) throw new FormError("You can't change your own commission. Ask another manager.");
    const month = str(fd, "month", { required: true, max: 7 })!;
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new FormError("month is not valid");
    const rate = num(fd, "commission_rate", { required: true, min: 0 })!;
    if (rate > 100) throw new FormError("commission rate can't be more than 100%");
    const target = num(fd, "target_amount", { min: 0 });
    const user = await queryOne<{ name: string }>("UPDATE auth.users SET commission_rate = $2 WHERE id = $1 RETURNING name", [uid, rate]);
    if (!user) throw new FormError("Staff member not found.");
    if (target === null) await query("DELETE FROM finance.staff_targets WHERE user_id = $1 AND month = $2::date", [uid, `${month}-01`]);
    else await query(
      `INSERT INTO finance.staff_targets (user_id, month, target_amount) VALUES ($1, $2::date, $3)
       ON CONFLICT (user_id, month) DO UPDATE SET target_amount = EXCLUDED.target_amount`, [uid, `${month}-01`, target]);
    logActivity(userActor(me), "update", "commission", uid, `Set ${user.name}: commission ${rate}%, target for ${month} ${target ?? "none"}`);
    revalidatePath("/commissions");
    return { ok: "Saved." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function saveCommissionBase(_: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requirePermission("commissions.manage");
  try {
    const base = oneOf(fd, "commission_base", ["profit", "sales"] as const);
    await setConfig("commission_base", base);
    logActivity(userActor(me), "update", "settings", null, `Commission is now paid on ${base}`);
    revalidatePath("/commissions");
    return { ok: "Saved." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}
