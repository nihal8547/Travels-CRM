"use server";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/dal";
import { queryOne } from "@/lib/db";
import * as svc from "@/lib/services/accounts";
import { id, str, errorMessage, type ActionState } from "@/lib/forms";
import { label, money, todayISO } from "@/lib/format";
import { logActivity, userActor } from "@/lib/audit";

function refresh() {
  revalidatePath("/accounts", "layout");
}

export async function addOfficeExpense(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requirePermission("accounts.edit");
  try {
    const e = await svc.addOfficeExpense(fd, user.id);
    logActivity(userActor(user), "create", "office_expense", e.id,
      `Added ${label(e.category)} expense ${money(e.amount)}${fd.get("payee") ? ` to ${fd.get("payee")}` : ""}${e.paid ? " (paid)" : " (not paid yet)"}`);
    refresh();
    return { ok: "Expense saved." };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

export async function setOfficeExpensePaid(fd: FormData) {
  const user = await requirePermission("accounts.edit");
  const eid = id(fd.get("id"));
  const paid = fd.get("paid") === "true";
  try {
    const e = await svc.setOfficeExpensePaid(eid, paid, str(fd, "method", { max: 20 }));
    logActivity(userActor(user), "update", "office_expense", eid, `${label(e.category)} expense ${money(e.amount)}${e.payee ? ` (${e.payee})` : ""} marked ${paid ? "paid" : "unpaid"}`);
    refresh();
  } catch { /* already gone */ }
}

export async function deleteOfficeExpense(fd: FormData) {
  const user = await requirePermission("accounts.edit");
  const eid = id(fd.get("id"));
  try {
    const e = await svc.deleteOfficeExpense(eid);
    logActivity(userActor(user), "delete", "office_expense", eid, `Deleted ${label(e.category)} expense ${money(e.amount)} of ${e.spent_on}`);
    refresh();
  } catch { /* already gone */ }
}

// Payables: pay a vendor cost of a booking.
export async function payVendorCost(fd: FormData) {
  const user = await requirePermission("accounts.edit");
  const eid = id(fd.get("id"));
  const row = await queryOne<{ booking_id: string; amount: string; category: string }>(
    "UPDATE finance.expenses SET paid = true, paid_on = $2::date WHERE id = $1 AND NOT paid RETURNING booking_id, amount, category", [eid, todayISO()]);
  if (row) {
    logActivity(userActor(user), "update", "expense", Number(row.booking_id), `${label(row.category)} cost ${money(row.amount)} on booking #${row.booking_id} marked paid`);
    refresh();
    revalidatePath(`/bookings/${row.booking_id}`);
  }
}
