"use server";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/dal";
import { query, queryOne } from "@/lib/db";
import * as svc from "@/lib/services/bookings";
import { sendAutomationEvent } from "@/lib/automation";
import { str, dateStr, oneOf, id, errorMessage, type ActionState } from "@/lib/forms";

const OP_TYPES = ["pickup", "departure", "arrival", "hotel", "visa", "other"] as const;

export async function addPayment(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requirePermission("payments.record");
  try {
    const bookingId = id(fd.get("booking_id"));
    await svc.addPayment(bookingId, fd, user.id);
    revalidatePath(`/bookings/${bookingId}`);
    return { ok: "Payment recorded." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function setBookingStatus(fd: FormData) {
  await requirePermission("bookings.edit");
  const bid = id(fd.get("id"));
  await svc.setBookingStatus(bid, oneOf(fd, "status", svc.BOOKING_STATUSES));
  revalidatePath(`/bookings/${bid}`);
}

export async function addOperation(_: ActionState, fd: FormData): Promise<ActionState> {
  await requirePermission("operations.edit");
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
    if (bookingId) revalidatePath(`/bookings/${bookingId}`);
    revalidatePath("/operations");
    return { ok: "Task added." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function toggleOperation(fd: FormData) {
  await requirePermission("operations.edit");
  const row = await queryOne<{ booking_id: string | null }>(
    `UPDATE ops.operations SET status = CASE WHEN status = 'done' THEN 'pending' ELSE 'done' END
      WHERE id = $1 RETURNING booking_id`, [id(fd.get("id"))]);
  revalidatePath("/operations");
  if (row?.booking_id) revalidatePath(`/bookings/${row.booking_id}`);
}
