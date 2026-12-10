import "server-only";
import { after } from "next/server";
import { queryOne, transaction } from "../db";
import { sendAutomationEvent } from "../automation";
import { emit } from "../events";
import { str, num, dateStr, oneOf, id, normalizePhone, FormError, NotFoundError } from "../forms";

// Business rules for enquiries. Used by the pages (server actions) and by the REST API,
// so both always behave the same way.

export const SOURCES = ["phone", "whatsapp", "walk_in", "website", "referral", "other"] as const;
export const STATUSES = ["new", "follow_up", "confirmed", "booked", "cancelled"] as const;
// Statuses staff can pick by hand. "booked" is set automatically when a payment creates the booking.
export const MANUAL_STATUSES = ["new", "follow_up", "confirmed", "cancelled"] as const;
export const METHODS = ["cash", "card", "bank_transfer", "online", "other"] as const;

function background(task: () => Promise<unknown>) {
  after(() => task().catch((e) => console.error("[background]", e)));
}

export async function createEnquiry(fd: FormData, actorId: number | null) {
  const name = str(fd, "name", { required: true, max: 120 })!;
  const phone = normalizePhone(str(fd, "phone", { required: true, max: 30 })!);
  const email = str(fd, "email", { max: 120 });
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new FormError("email is not valid");
  const destination = str(fd, "destination", { required: true, max: 120 })!;
  const travelDate = dateStr(fd, "travel_date");
  const pax = num(fd, "pax", { min: 1 }) ?? 1;
  const budget = num(fd, "budget", { min: 0 });
  const source = oneOf(fd, "source", SOURCES, "phone");
  const notes = str(fd, "notes");
  const assigned = str(fd, "assigned_to") ? id(fd.get("assigned_to")) : actorId;

  const row = await transaction(async (c) => {
    // Find the customer by phone, or create them. One statement, no race.
    const { rows: [cust] } = await c.query<{ id: string; name: string }>(
      `INSERT INTO crm.customers (name, phone, email) VALUES ($1,$2,$3)
       ON CONFLICT (phone) DO UPDATE SET email = coalesce(crm.customers.email, EXCLUDED.email)
       RETURNING id, name`,
      [name, phone, email],
    );
    // The phone already belongs to someone else (often a family member): keep the
    // customer, and remember who this trip is for, so invoices use the right name.
    const sameName = (a: string, b: string) => a.trim().toLowerCase().replace(/\s+/g, " ") === b.trim().toLowerCase().replace(/\s+/g, " ");
    const traveller = str(fd, "traveller_name", { max: 120 }) ?? (sameName(cust.name, name) ? null : name);
    const { rows: [enq] } = await c.query<{ id: string }>(
      `INSERT INTO crm.enquiries (customer_id, destination, travel_date, pax, budget, source, notes, assigned_to, traveller_name)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [cust.id, destination, travelDate, pax, budget, source, notes, assigned, traveller],
    );
    return { id: Number(enq.id), customer_id: Number(cust.id), existing: !sameName(cust.name, name) ? cust.name : null };
  });

  background(() => sendAutomationEvent("enquiry.created", { enquiryId: row.id }));
  background(() => emit("enquiry.created", { id: row.id, customer_id: row.customer_id, name, phone, email, destination, travel_date: travelDate, pax, source }));
  return row;
}

export async function updateEnquiry(enquiryId: number, fd: FormData) {
  let status = oneOf(fd, "status", MANUAL_STATUSES);
  const followUp = dateStr(fd, "follow_up_date");
  // Automatic: giving a new enquiry a follow-up date moves it to Follow-up.
  if (status === "new" && followUp) status = "follow_up";
  if (status === "follow_up" && !followUp) throw new FormError("Pick a follow-up date.");
  const assigned = str(fd, "assigned_to") ? id(fd.get("assigned_to")) : null;
  const notes = str(fd, "notes");
  const updated = await queryOne(
    `UPDATE crm.enquiries SET status = $2, follow_up_date = $3, assigned_to = $4, notes = $5, updated_at = now()
      WHERE id = $1 AND status <> 'booked' RETURNING id`,
    [enquiryId, status, followUp, assigned, notes],
  );
  if (!updated) throw new FormError("Enquiry not found, or it is already booked. Change the booking status instead.");
  background(() => emit("enquiry.updated", { id: enquiryId, status, follow_up_date: followUp, assigned_to: assigned }));
}

// Main flow: enquiry -> payment -> booking, in one transaction.
export async function markPaid(enquiryId: number, fd: FormData, actorId: number | null) {
  const total = num(fd, "total_amount", { required: true, min: 0 })!;
  // A deposit of 0 is allowed: corporate and credit customers often pay later.
  const amount = num(fd, "amount", { min: 0 }) ?? 0;
  if (amount > total) throw new FormError("Amount paid can't be more than the total.");
  const method = oneOf(fd, "method", METHODS);
  const reference = str(fd, "reference", { max: 120 });
  const startDate = dateStr(fd, "start_date", { required: true })!;
  const endDate = dateStr(fd, "end_date");
  if (endDate && endDate < startDate) throw new FormError("End date must be after the start date.");
  const packageId = str(fd, "package_id") ? id(fd.get("package_id")) : null;

  const res = await transaction(async (c) => {
    // Lock the enquiry so two clicks can't create two bookings.
    const { rows: [e] } = await c.query<{ customer_id: string; destination: string; pax: number; status: string; name: string; phone: string; email: string | null; traveller_name: string | null }>(
      `SELECT e.customer_id, e.destination, e.pax, e.status, cu.name, cu.phone, cu.email, e.traveller_name
         FROM crm.enquiries e JOIN crm.customers cu ON cu.id = e.customer_id
        WHERE e.id = $1 FOR UPDATE OF e`,
      [enquiryId],
    );
    if (!e) throw new NotFoundError("Enquiry not found");
    if (e.status === "booked") throw new FormError("This enquiry is already booked.");
    if (e.status === "cancelled") throw new FormError("This enquiry is cancelled. Change its status first.");
    const { rows: [b] } = await c.query<{ id: string }>(
      `INSERT INTO ops.bookings (enquiry_id, customer_id, package_id, destination, start_date, end_date, pax, total_amount, created_by, traveller_name)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [enquiryId, e.customer_id, packageId, e.destination, startDate, endDate, e.pax, total, actorId, e.traveller_name],
    );
    let p: { id: string } | null = null;
    if (amount > 0) {
      ({ rows: [p] } = await c.query<{ id: string }>(
        `INSERT INTO finance.payments (booking_id, amount, method, reference, received_by) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
        [b.id, amount, method, reference, actorId],
      ));
    }
    await c.query(`UPDATE crm.enquiries SET status = 'booked', follow_up_date = NULL, updated_at = now() WHERE id = $1`, [enquiryId]);
    return { booking_id: Number(b.id), payment_id: p ? Number(p.id) : null, ...e };
  });

  // A first payment sends the receipt/invoice message; a booking with no deposit yet sends the booking message.
  background(() => sendAutomationEvent(amount > 0 ? "payment.received" : "booking.created", { bookingId: res.booking_id }));
  background(() => emit("enquiry.paid", {
    enquiry_id: enquiryId, booking_id: res.booking_id, payment_id: res.payment_id, customer_id: Number(res.customer_id),
    destination: res.destination, start_date: startDate, end_date: endDate, total_amount: total, amount_paid: amount, method,
  }));
  background(() => emit("enquiry.updated", { id: enquiryId, status: "booked", auto: true, reason: "payment_received" }));
  return { booking_id: res.booking_id, payment_id: res.payment_id };
}

// Quick status change (buttons on the enquiry page).
export async function setStatus(enquiryId: number, status: "new" | "confirmed" | "cancelled") {
  const row = await queryOne(
    `UPDATE crm.enquiries SET status = $2, follow_up_date = CASE WHEN $2 = 'new' THEN follow_up_date ELSE NULL END, updated_at = now()
      WHERE id = $1 AND status <> 'booked' RETURNING id`, [enquiryId, status]);
  if (!row) throw new FormError("Enquiry not found, or it is already booked. Change the booking status instead.");
  background(() => emit("enquiry.updated", { id: enquiryId, status }));
}

// Leads board: drag a card to another column. Booked is never set here (a booking
// needs a payment), and a lead that is already booked cannot be moved.
export async function moveStatus(enquiryId: number, status: "new" | "follow_up" | "confirmed" | "cancelled", today: string) {
  const row = await queryOne(
    `UPDATE crm.enquiries
        SET status = $2,
            follow_up_date = CASE WHEN $2 = 'follow_up' THEN coalesce(follow_up_date, $3::date + 1)
                                  WHEN $2 = 'new' THEN follow_up_date ELSE NULL END,
            updated_at = now()
      WHERE id = $1 AND status <> 'booked' RETURNING id, follow_up_date::text`, [enquiryId, status, today]);
  if (!row) throw new FormError("This lead is already booked. Open the trip to change it.");
  background(() => emit("enquiry.updated", { id: enquiryId, status }));
  return row as { id: string; follow_up_date: string | null };
}

// Automatic: an approved quotation means the customer has confirmed.
export async function onQuotationApproved(enquiryId: number) {
  const row = await queryOne(
    `UPDATE crm.enquiries SET status = 'confirmed', follow_up_date = NULL, updated_at = now()
      WHERE id = $1 AND status IN ('new','follow_up') RETURNING id`, [enquiryId]);
  if (row) background(() => emit("enquiry.updated", { id: enquiryId, status: "confirmed", auto: true, reason: "quotation_approved" }));
}
