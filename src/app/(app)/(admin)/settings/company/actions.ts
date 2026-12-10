"use server";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/dal";
import { COMPANY_KEYS, setConfig } from "@/lib/config";
import { str, errorMessage, FormError, type ActionState } from "@/lib/forms";
import { logActivity, userActor } from "@/lib/audit";

export async function saveCompany(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requirePermission("company.manage");
  try {
    const values = Object.fromEntries(COMPANY_KEYS.map((k) => [k, str(fd, k, { max: k === "company_address" || k === "invoice_note" ? 300 : 120 })]));
    if (!values.company_name) throw new FormError("company name is required");
    if (values.company_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.company_email)) throw new FormError("company email is not valid");
    for (const k of COMPANY_KEYS) await setConfig(k, values[k]);
    logActivity(userActor(user), "update", "settings", null, "Changed company details (invoices and vouchers)");
    revalidatePath("/settings/company");
    return { ok: "Saved. New invoices and vouchers use these details." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}
