import "server-only";
import { after } from "next/server";
import { queryOne, transaction } from "../db";
import { emit } from "../events";
import { sendAutomationEvent } from "../automation";
import { str, num, oneOf, FormError, NotFoundError } from "../forms";
import { METHODS } from "./enquiries";

export const BOOKING_STATUSES = ["confirmed", "completed", "cancelled"] as const;

export async function addPayment(bookingId: number, fd: FormData, actorId: number | null) {
  const amount = num(fd, "amount", { required: true, min: 0.01 })!;
  const method = oneOf(fd, "method", METHODS);
  const reference = str(fd, "reference", { max: 120 });
  // Lock the booking row so two payments at once can't overpay.
  const res = await transaction(async (c) => {
    const { rows: [b] } = await c.query<{ balance: string; status: string }>(
      `SELECT b.status, b.total_amount - coalesce((SELECT sum(amount) FROM finance.payments WHERE booking_id = b.id),0) AS balance
         FROM ops.bookings b WHERE b.id = $1 FOR UPDATE`, [bookingId]);
    if (!b) throw new NotFoundError("Booking not found");
    if (b.status === "cancelled") throw new FormError("This booking is cancelled.");
    if (amount > Number(b.balance) + 0.001) throw new FormError(`Amount is more than the balance (${b.balance}).`);
    const { rows: [p] } = await c.query<{ id: string }>(
      "INSERT INTO finance.payments (booking_id, amount, method, reference, received_by) VALUES ($1,$2,$3,$4,$5) RETURNING id",
      [bookingId, amount, method, reference, actorId]);
    return { payment_id: Number(p.id), balance: Number(b.balance) - amount };
  });
  after(() => emit("payment.received", { booking_id: bookingId, payment_id: res.payment_id, amount, method, reference, balance: res.balance })
    .catch((e) => console.error("[background]", e)));
  // Updates the balance n8n knows (the balance reminder is skipped once paid).
  after(() => sendAutomationEvent("payment.received", { bookingId }).catch((e) => console.error("[background]", e)));
  return res;
}

export async function setBookingStatus(bookingId: number, status: (typeof BOOKING_STATUSES)[number]) {
  const row = await queryOne("UPDATE ops.bookings SET status = $2 WHERE id = $1 RETURNING id", [bookingId, status]);
  if (!row) throw new NotFoundError("Booking not found");
  after(() => emit("booking.status_changed", { booking_id: bookingId, status }).catch((e) => console.error("[background]", e)));
  after(() => sendAutomationEvent(status === "cancelled" ? "booking.cancelled" : "booking.updated", { bookingId })
    .catch((e) => console.error("[background]", e)));
}
