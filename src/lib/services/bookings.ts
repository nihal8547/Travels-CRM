import "server-only";
import { after } from "next/server";
import { transaction } from "../db";
import { emit } from "../events";
import { sendAutomationEvent } from "../automation";
import { str, num, dateStr, oneOf, FormError, NotFoundError } from "../forms";
import { METHODS } from "./enquiries";

export const BOOKING_STATUSES = ["confirmed", "completed", "cancelled"] as const;

function background(task: () => Promise<unknown>) {
  after(() => task().catch((e) => console.error("[background]", e)));
}

type Locked = { status: string; total_amount: string; paid: string; enquiry_id: string | null };

// Locks the booking row and returns its status, price and net amount paid
// (payments minus refunds, voided entries left out).
async function lockBooking(c: import("pg").PoolClient, bookingId: number): Promise<Locked> {
  const { rows: [b] } = await c.query<Locked>(
    `SELECT b.status, b.total_amount, b.enquiry_id,
            coalesce((SELECT sum(amount) FROM finance.money WHERE booking_id = b.id), 0) AS paid
       FROM ops.bookings b WHERE b.id = $1 FOR UPDATE`, [bookingId]);
  if (!b) throw new NotFoundError("Booking not found");
  return b;
}

export async function addPayment(bookingId: number, fd: FormData, actorId: number | null) {
  const amount = num(fd, "amount", { required: true, min: 0.01 })!;
  const method = oneOf(fd, "method", METHODS);
  const reference = str(fd, "reference", { max: 120 });
  // Lock the booking row so two payments at once can't overpay.
  const res = await transaction(async (c) => {
    const b = await lockBooking(c, bookingId);
    if (b.status === "cancelled") throw new FormError("This booking is cancelled.");
    const balance = Number(b.total_amount) - Number(b.paid);
    if (amount > balance + 0.001) throw new FormError(`Amount is more than the balance (${balance.toFixed(2)}).`);
    const { rows: [p] } = await c.query<{ id: string }>(
      "INSERT INTO finance.payments (booking_id, amount, method, reference, received_by) VALUES ($1,$2,$3,$4,$5) RETURNING id",
      [bookingId, amount, method, reference, actorId]);
    return { payment_id: Number(p.id), balance: balance - amount };
  });
  background(() => emit("payment.received", { booking_id: bookingId, payment_id: res.payment_id, amount, method, reference, balance: res.balance }));
  // Updates the balance n8n knows (the balance reminder is skipped once paid).
  background(() => sendAutomationEvent("payment.received", { bookingId }));
  return res;
}

// Money given back to the customer. It can't be more than what they paid.
export async function addRefund(bookingId: number, fd: FormData, actorId: number | null) {
  const amount = num(fd, "refund_amount", { required: true, min: 0.01 })!;
  const method = oneOf(fd, "refund_method", METHODS, "cash");
  const reference = str(fd, "refund_reference", { max: 120 });
  const res = await transaction(async (c) => {
    const b = await lockBooking(c, bookingId);
    if (amount > Number(b.paid) + 0.001) throw new FormError(`A refund can't be more than the customer paid (${Number(b.paid).toFixed(2)}).`);
    if (b.status !== "cancelled" && Number(b.paid) - amount < 0) throw new FormError("Refund is too large.");
    const { rows: [p] } = await c.query<{ id: string }>(
      "INSERT INTO finance.payments (booking_id, kind, amount, method, reference, received_by) VALUES ($1,'refund',$2,$3,$4,$5) RETURNING id",
      [bookingId, amount, method, reference, actorId]);
    return { refund_id: Number(p.id), amount, kept: Number(b.paid) - amount };
  });
  background(() => sendAutomationEvent("booking.updated", { bookingId }));
  return res;
}

// A wrong entry is voided, never deleted: it stays visible (struck through) with who and why.
export async function voidPayment(paymentId: number, reason: string, actorId: number | null) {
  const res = await transaction(async (c) => {
    const { rows: [p] } = await c.query<{ booking_id: string; amount: string; kind: string; voided_at: string | null }>(
      "SELECT booking_id, amount, kind, voided_at FROM finance.payments WHERE id = $1", [paymentId]);
    if (!p) throw new NotFoundError("Payment not found");
    if (p.voided_at) throw new FormError("This entry is already voided.");
    await lockBooking(c, Number(p.booking_id));
    // Voiding a refund adds money back, voiding a payment takes it away. Either is fine
    // as long as the customer does not end up having paid more than the price.
    await c.query("UPDATE finance.payments SET voided_at = now(), voided_by = $2, void_reason = $3 WHERE id = $1", [paymentId, actorId, reason]);
    const now = await lockBooking(c, Number(p.booking_id));
    if (now.status !== "cancelled" && Number(now.paid) > Number(now.total_amount) + 0.001) {
      throw new FormError("Voiding this refund would make the paid amount more than the trip price. Change the price first.");
    }
    return { booking_id: Number(p.booking_id), amount: p.amount, kind: p.kind };
  });
  background(() => sendAutomationEvent("booking.updated", { bookingId: res.booking_id }));
  return res;
}

// Correct a booking: price, dates, travellers, traveller name, destination, notes, invoice date.
export async function updateBooking(bookingId: number, fd: FormData) {
  const total = num(fd, "total_amount", { required: true, min: 0 })!;
  if (total > 10_000_000) throw new FormError("Price is too large.");
  const startDate = dateStr(fd, "start_date", { required: true })!;
  const endDate = dateStr(fd, "end_date");
  if (endDate && endDate < startDate) throw new FormError("End date must be after the start date.");
  const pax = num(fd, "pax", { required: true, min: 1 })!;
  if (!Number.isInteger(pax)) throw new FormError("Travellers must be a whole number.");
  const destination = str(fd, "destination", { required: true, max: 120 })!;
  const traveller = str(fd, "traveller_name", { max: 120 });
  const invoiceDate = dateStr(fd, "invoice_date");
  const notes = str(fd, "notes", { max: 1000 });
  const changes = await transaction(async (c) => {
    const { rows: [old] } = await c.query<{ total_amount: string; start_date: string; end_date: string | null; pax: number; destination: string; traveller_name: string | null; status: string }>(
      "SELECT total_amount, start_date::text, end_date::text, pax, destination, traveller_name, status FROM ops.bookings WHERE id = $1", [bookingId]);
    if (!old) throw new NotFoundError("Booking not found");
    const b = await lockBooking(c, bookingId);
    if (b.status !== "cancelled" && total + 0.001 < Number(b.paid)) {
      throw new FormError(`The customer has already paid ${Number(b.paid).toFixed(2)}. To lower the price below that, record a refund first.`);
    }
    await c.query(
      `UPDATE ops.bookings SET total_amount = $2, start_date = $3, end_date = $4, pax = $5, destination = $6, traveller_name = $7,
              invoice_date = coalesce($8::date, invoice_date), notes = $9 WHERE id = $1`,
      [bookingId, total, startDate, endDate, pax, destination, traveller, invoiceDate, notes]);
    const changes: Record<string, [unknown, unknown]> = {};
    const cmp = (k: string, a: unknown, z: unknown) => { if (String(a ?? "") !== String(z ?? "")) changes[k] = [a, z]; };
    cmp("price", Number(old.total_amount), total); cmp("start", old.start_date, startDate); cmp("end", old.end_date, endDate);
    cmp("pax", old.pax, pax); cmp("destination", old.destination, destination); cmp("traveller", old.traveller_name, traveller);
    return changes;
  });
  // A new date or price reaches the WhatsApp reminders (n8n only messages the traveller on a new travel date).
  if (Object.keys(changes).length) background(() => sendAutomationEvent("booking.updated", { bookingId }));
  return changes;
}

// Cancel a booking with a reason. An optional refund is recorded at the same time.
// Whatever the customer paid and was not refunded is kept as cancellation income;
// vendor costs stay on the booking (remove any the vendor gives back).
export async function cancelBooking(bookingId: number, fd: FormData, actorId: number | null) {
  const reason = str(fd, "cancel_reason", { required: true, max: 300 })!;
  const refund = num(fd, "refund_amount", { min: 0 }) ?? 0;
  const method = oneOf(fd, "refund_method", METHODS, "cash");
  const res = await transaction(async (c) => {
    const b = await lockBooking(c, bookingId);
    if (b.status === "cancelled") throw new FormError("This booking is already cancelled.");
    if (refund > Number(b.paid) + 0.001) throw new FormError(`A refund can't be more than the customer paid (${Number(b.paid).toFixed(2)}).`);
    await c.query("UPDATE ops.bookings SET status = 'cancelled', cancelled_at = now(), cancel_reason = $2 WHERE id = $1", [bookingId, reason]);
    if (b.enquiry_id) await c.query("UPDATE crm.enquiries SET status = 'cancelled', updated_at = now() WHERE id = $1", [b.enquiry_id]);
    if (refund > 0) {
      await c.query("INSERT INTO finance.payments (booking_id, kind, amount, method, reference, received_by) VALUES ($1,'refund',$2,$3,$4,$5)",
        [bookingId, refund, method, str(fd, "refund_reference", { max: 120 }), actorId]);
    }
    return { enquiry_id: b.enquiry_id, paid: Number(b.paid), refund, kept: Number(b.paid) - refund };
  });
  background(async () => {
    await emit("booking.status_changed", { booking_id: bookingId, status: "cancelled", reason, refund: res.refund });
    if (res.enquiry_id) await emit("enquiry.updated", { id: Number(res.enquiry_id), status: "cancelled", auto: true, reason: "booking_status_changed" });
  });
  background(() => sendAutomationEvent("booking.cancelled", { bookingId }));
  return res;
}

// Confirmed <-> completed, or reopening a cancelled booking. Cancelling goes through cancelBooking.
export async function setBookingStatus(bookingId: number, status: "confirmed" | "completed") {
  const res = await transaction(async (c) => {
    const { rows: [b] } = await c.query<{ enquiry_id: string | null; status: string }>(
      "SELECT enquiry_id, status FROM ops.bookings WHERE id = $1 FOR UPDATE", [bookingId]);
    if (!b) throw new NotFoundError("Booking not found");
    await c.query("UPDATE ops.bookings SET status = $2, cancelled_at = NULL, cancel_reason = NULL WHERE id = $1", [bookingId, status]);
    if (b.enquiry_id) {
      await c.query("UPDATE crm.enquiries SET status = 'booked', updated_at = now() WHERE id = $1 AND status <> 'booked'", [b.enquiry_id]);
    }
    return b;
  });
  background(async () => {
    await emit("booking.status_changed", { booking_id: bookingId, status });
    if (res.enquiry_id && res.status === "cancelled") await emit("enquiry.updated", { id: Number(res.enquiry_id), status: "booked", auto: true, reason: "booking_status_changed" });
  });
  background(() => sendAutomationEvent("booking.updated", { bookingId }));
  return { previous: res.status };
}

