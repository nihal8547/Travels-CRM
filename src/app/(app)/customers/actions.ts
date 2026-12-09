"use server";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/dal";
import { queryOne } from "@/lib/db";
import { sendAutomationEvent } from "@/lib/automation";
import { str, dateStr, id, errorMessage, type ActionState, normalizePhone } from "@/lib/forms";
import { logActivity, userActor } from "@/lib/audit";

export async function updateCustomer(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requirePermission("customers.edit");
  try {
    const cid = id(fd.get("id"));
    const row = await queryOne(
      `UPDATE crm.customers SET name = $2, phone = $3, email = $4, nationality = $5, passport_no = $6, passport_expiry = $7, notes = $8
        WHERE id = $1 RETURNING id`,
      [cid, str(fd, "name", { required: true, max: 120 }), normalizePhone(str(fd, "phone", { required: true, max: 30 })!),
        str(fd, "email", { max: 120 }), str(fd, "nationality", { max: 60 }), str(fd, "passport_no", { max: 30 }),
        dateStr(fd, "passport_expiry"), str(fd, "notes")],
    );
    if (!row) return { error: "Customer not found." };
    // New phone, email or passport date reaches the WhatsApp reminders.
    after(() => sendAutomationEvent("customer.updated", { customerId: cid }).catch((e) => console.error("[background]", e)));
    logActivity(userActor(user), "update", "customer", cid, `Updated customer ${fd.get("name")}`);
    revalidatePath(`/customers/${cid}`);
    return { ok: "Saved." };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}
