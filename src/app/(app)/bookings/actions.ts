"use server";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/dal";
import { query, queryOne } from "@/lib/db";
import * as svc from "@/lib/services/bookings";
import { sendAutomationEvent, sendInvoiceNow, automationConnected, AutomationError } from "@/lib/automation";
import { str, dateStr, oneOf, id, errorMessage, type ActionState } from "@/lib/forms";
import { logActivity, userActor } from "@/lib/audit";
import { money } from "@/lib/format";

const OP_TYPES = ["pickup", "departure", "arrival", "hotel", "visa", "other"] as const;

export async function addPayment(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requirePermission("payments.record");
  try {
    const bookingId = id(fd.get("booking_id"));
    const res = await svc.addPayment(bookingId, fd, user.id);
    logActivity(userActor(user), "payment", "booking", bookingId, `Recorded payment of ${fd.get("amount")} on booking #${bookingId}`, { payment_id: res.payment_id });
    revalidatePath(`/bookings/${bookingId}`);
    return { ok: "Payment recorded." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function sendInvoice(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requirePermission("bookings.edit");
  try {
    const bookingId = id(fd.get("booking_id"));
    if (!(await automationConnected())) return { error: "WhatsApp automation is not connected (Settings > Integrations)." };
    const queued = await sendInvoiceNow(bookingId);
    if (!queued) return { error: "Not sent: the customer has no WhatsApp number, or the Invoice message is turned off in Message Templates." };
    logActivity(userActor(user), "update", "booking", bookingId, `Sent the invoice of booking #${bookingId} on WhatsApp`);
    return { ok: "Invoice is on its way on WhatsApp." };
  } catch (e) {
    return { error: e instanceof AutomationError ? e.message : errorMessage(e) };
  }
}

export async function setBookingStatus(fd: FormData) {
  const bid = id(fd.get("id"));
  const status = oneOf(fd, "status", ["confirmed", "completed"] as const);
  const user = await requirePermission("bookings.edit");
  const cur = await queryOne<{ status: string }>("SELECT status FROM ops.bookings WHERE id = $1", [bid]);
  // Reopening a cancelled booking changes the money, so it needs the manage permission.
  if (cur?.status === "cancelled") await requirePermission("bookings.manage");
  try {
    await svc.setBookingStatus(bid, status);
    logActivity(userActor(user), "status", "booking", bid, `Booking #${bid} marked ${status}`);
  } catch (e) { console.error(e); }
  revalidatePath(`/bookings/${bid}`);
}

export async function updateBooking(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requirePermission("bookings.manage");
  try {
    const bid = id(fd.get("booking_id"));
    const changes = await svc.updateBooking(bid, fd);
    const what = Object.entries(changes).map(([k, [a, b]]) => `${k} ${a ?? "-"} → ${b ?? "-"}`).join(", ");
    logActivity(userActor(user), "update", "booking", bid, `Edited booking #${bid}${what ? `: ${what}` : ""}`, { changes });
    revalidatePath(`/bookings/${bid}`);
    return { ok: "Booking saved." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function cancelBooking(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requirePermission("bookings.manage");
  try {
    const bid = id(fd.get("booking_id"));
    const r = await svc.cancelBooking(bid, fd, user.id);
    logActivity(userActor(user), "status", "booking", bid,
      `Booking #${bid} cancelled: ${fd.get("cancel_reason")}. Refunded ${money(r.refund)}, kept ${money(r.kept)}`, { refund: r.refund, kept: r.kept });
    revalidatePath(`/bookings/${bid}`);
    return { ok: "Booking cancelled." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function addRefund(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requirePermission("bookings.manage");
  try {
    const bid = id(fd.get("booking_id"));
    const r = await svc.addRefund(bid, fd, user.id);
    logActivity(userActor(user), "payment", "booking", bid, `Refunded ${money(r.amount)} on booking #${bid}`, { refund_id: r.refund_id });
    revalidatePath(`/bookings/${bid}`);
    return { ok: "Refund recorded." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function voidPayment(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requirePermission("bookings.manage");
  try {
    const pid = id(fd.get("payment_id"));
    const reason = str(fd, "void_reason", { required: true, max: 300 })!;
    const r = await svc.voidPayment(pid, reason, user.id);
    logActivity(userActor(user), "delete", "booking", r.booking_id,
      `Voided ${r.kind} of ${money(r.amount)} on booking #${r.booking_id}: ${reason}`, { payment_id: pid });
    revalidatePath(`/bookings/${r.booking_id}`);
    return { ok: "Entry voided." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function addOperation(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requirePermission("operations.edit");
  try {
    const bookingId = str(fd, "booking_id") ? id(fd.get("booking_id")) : null;
    const opTime = str(fd, "op_time", { max: 5 });
    if (opTime && !/^\d{2}:\d{2}$/.test(opTime)) return { error: "Time is not valid." };
    const type = oneOf(fd, "type", OP_TYPES);
    await query(
      `INSERT INTO ops.operations (booking_id, op_date, op_time, type, title, vendor_id, assigned_to, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [bookingId, dateStr(fd, "op_date", { required: true }), opTime, type,
        str(fd, "title", { required: true, max: 160 }),
        str(fd, "vendor_id") ? id(fd.get("vendor_id")) : null,
        str(fd, "assigned_to") ? id(fd.get("assigned_to")) : null, str(fd, "notes")]);
    // A pickup time lets n8n send the "pickup in 2 hours" WhatsApp.
    if (bookingId && type === "pickup" && opTime) {
      after(() => sendAutomationEvent("booking.updated", { bookingId }).catch((e) => console.error("[background]", e)));
    }
    logActivity(userActor(user), "create", "operation", bookingId, `Added task "${fd.get("title")}" on ${fd.get("op_date")}${bookingId ? ` for booking #${bookingId}` : ""}`);
    if (bookingId) revalidatePath(`/bookings/${bookingId}`);
    revalidatePath("/operations");
    return { ok: "Task added." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function toggleOperation(fd: FormData) {
  const user = await requirePermission("operations.edit");
  const opId = id(fd.get("id"));
  const row = await queryOne<{ booking_id: string | null; status: string; title: string }>(
    `UPDATE ops.operations SET status = CASE WHEN status = 'done' THEN 'pending' ELSE 'done' END
      WHERE id = $1 RETURNING booking_id, status, title`, [opId]);
  if (row) logActivity(userActor(user), "status", "operation", opId, `Task "${row.title}" marked ${row.status}`);
  revalidatePath("/operations");
  revalidatePath("/");
  if (row?.booking_id) revalidatePath(`/bookings/${row.booking_id}`);
}
