"use server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/dal";
import { query, queryOne, transaction } from "@/lib/db";
import { str, num, dateStr, oneOf, id, errorMessage, type ActionState } from "@/lib/forms";

const METHODS = ["cash", "card", "bank_transfer", "online", "other"] as const;
const OP_TYPES = ["pickup", "departure", "arrival", "hotel", "visa", "other"] as const;

export async function addPayment(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    const bookingId = id(fd.get("booking_id"));
    const amount = num(fd, "amount", { required: true, min: 0.01 })!;
    const method = oneOf(fd, "method", METHODS);
    const reference = str(fd, "reference", { max: 120 });
    // Lock the booking row so two payments at once can't overpay.
    const err = await transaction(async (c) => {
      const { rows: [b] } = await c.query<{ balance: string; status: string }>(
        `SELECT b.status, b.total_amount - coalesce((SELECT sum(amount) FROM finance.payments WHERE booking_id = b.id),0) AS balance
           FROM ops.bookings b WHERE b.id = $1 FOR UPDATE`, [bookingId]);
      if (!b) return "Booking not found.";
      if (b.status === "cancelled") return "This booking is cancelled.";
      if (amount > Number(b.balance) + 0.001) return `Amount is more than the balance (${b.balance}).`;
      await c.query(
        "INSERT INTO finance.payments (booking_id, amount, method, reference, received_by) VALUES ($1,$2,$3,$4,$5)",
        [bookingId, amount, method, reference, user.id]);
      return null;
    });
    if (err) return { error: err };
    revalidatePath(`/bookings/${bookingId}`);
    return { ok: "Payment recorded." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function setBookingStatus(fd: FormData) {
  await requireUser();
  const bid = id(fd.get("id"));
  const status = oneOf(fd, "status", ["confirmed", "completed", "cancelled"] as const);
  await query("UPDATE ops.bookings SET status = $2 WHERE id = $1", [bid, status]);
  revalidatePath(`/bookings/${bid}`);
}

export async function addOperation(_: ActionState, fd: FormData): Promise<ActionState> {
  await requireUser();
  try {
    const bookingId = str(fd, "booking_id") ? id(fd.get("booking_id")) : null;
    const opTime = str(fd, "op_time", { max: 5 });
    if (opTime && !/^\d{2}:\d{2}$/.test(opTime)) return { error: "Time is not valid." };
    await query(
      `INSERT INTO ops.operations (booking_id, op_date, op_time, type, title, vendor_id, assigned_to, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [bookingId, dateStr(fd, "op_date", { required: true }), opTime, oneOf(fd, "type", OP_TYPES),
        str(fd, "title", { required: true, max: 160 }),
        str(fd, "vendor_id") ? id(fd.get("vendor_id")) : null,
        str(fd, "assigned_to") ? id(fd.get("assigned_to")) : null, str(fd, "notes")]);
    if (bookingId) revalidatePath(`/bookings/${bookingId}`);
    revalidatePath("/operations");
    return { ok: "Task added." };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function toggleOperation(fd: FormData) {
  await requireUser();
  const row = await queryOne<{ booking_id: string | null }>(
    `UPDATE ops.operations SET status = CASE WHEN status = 'done' THEN 'pending' ELSE 'done' END
      WHERE id = $1 RETURNING booking_id`, [id(fd.get("id"))]);
  revalidatePath("/operations");
  if (row?.booking_id) revalidatePath(`/bookings/${row.booking_id}`);
}
