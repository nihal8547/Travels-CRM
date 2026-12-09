"use server";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/dal";
import * as svc from "@/lib/services/expenses";
import { id, errorMessage, type ActionState } from "@/lib/forms";
import { label, money } from "@/lib/format";
import { logActivity, userActor } from "@/lib/audit";

function refresh(bookingId: string | number) {
  revalidatePath(`/bookings/${bookingId}`);
  revalidatePath("/expenses");
}

export async function addExpense(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requirePermission("expenses.edit");
  try {
    const bookingId = id(fd.get("booking_id"));
    const e = await svc.addExpense(bookingId, fd, user.id);
    logActivity(userActor(user), "create", "expense", bookingId, `Added ${label(e.category)} cost ${money(e.amount)} to booking #${bookingId}`);
    refresh(bookingId);
    return { ok: "Cost added." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function toggleExpensePaid(fd: FormData) {
  const user = await requirePermission("expenses.edit");
  const eid = id(fd.get("id"));
  try {
    const e = await svc.toggleExpensePaid(eid);
    logActivity(userActor(user), "update", "expense", Number(e.booking_id), `${label(e.category)} cost ${money(e.amount)} on booking #${e.booking_id} marked ${e.paid ? "paid" : "unpaid"}`);
    refresh(e.booking_id);
  } catch { /* already gone */ }
}

export async function deleteExpense(fd: FormData) {
  const user = await requirePermission("expenses.edit");
  const eid = id(fd.get("id"));
  try {
    const e = await svc.deleteExpense(eid);
    logActivity(userActor(user), "delete", "expense", Number(e.booking_id), `Removed ${label(e.category)} cost ${money(e.amount)} from booking #${e.booking_id}`);
    refresh(e.booking_id);
  } catch { /* already gone */ }
}

export async function updateExpense(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requirePermission("expenses.edit");
  try {
    const e = await svc.updateExpense(id(fd.get("id")), fd);
    logActivity(userActor(user), "update", "expense", Number(e.booking_id),
      `Changed ${label(e.category)} cost on booking #${e.booking_id}: ${money(e.old_amount)} → ${money(e.amount)}`);
    refresh(e.booking_id);
    return { ok: "Cost saved." };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}
