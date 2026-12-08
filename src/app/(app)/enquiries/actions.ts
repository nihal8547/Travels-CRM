"use server";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/dal";
import { query, queryOne, transaction } from "@/lib/db";
import { notify } from "@/lib/notify";
import { money, date } from "@/lib/format";
import { str, num, dateStr, oneOf, id, errorMessage, type ActionState } from "@/lib/forms";

const SOURCES = ["phone", "whatsapp", "walk_in", "website", "referral", "other"] as const;
const STATUSES = ["new", "follow_up", "lost"] as const; // "paid" is only set by markPaid
const METHODS = ["cash", "card", "bank_transfer", "online", "other"] as const;

export async function createEnquiry(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser();
  let newId: number;
  try {
    const name = str(fd, "name", { required: true, max: 120 })!;
    const phone = str(fd, "phone", { required: true, max: 30 })!.replace(/\s+/g, "");
    const email = str(fd, "email", { max: 120 });
    const destination = str(fd, "destination", { required: true, max: 120 })!;
    const travelDate = dateStr(fd, "travel_date");
    const pax = num(fd, "pax", { min: 1 }) ?? 1;
    const budget = num(fd, "budget", { min: 0 });
    const source = oneOf(fd, "source", SOURCES, "phone");
    const notes = str(fd, "notes");
    const assigned = str(fd, "assigned_to") ? id(fd.get("assigned_to")) : user.id;

    const row = await transaction(async (c) => {
      // Find the customer by phone, or create them. One statement, no race.
      const { rows: [cust] } = await c.query<{ id: string }>(
        `INSERT INTO crm.customers (name, phone, email) VALUES ($1,$2,$3)
         ON CONFLICT (phone) DO UPDATE SET email = coalesce(crm.customers.email, EXCLUDED.email)
         RETURNING id`,
        [name, phone, email],
      );
      const { rows: [enq] } = await c.query<{ id: string }>(
        `INSERT INTO crm.enquiries (customer_id, destination, travel_date, pax, budget, source, notes, assigned_to)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [cust.id, destination, travelDate, pax, budget, source, notes, assigned],
      );
      return { enquiryId: Number(enq.id), name, phone, email, destination };
    });
    newId = row.enquiryId;
    // Sent after the response, so the user does not wait for WhatsApp/email.
    after(() =>
      notify("enquiry_received", { name: row.name, phone: row.phone, email: row.email }, { destination: row.destination }, { type: "enquiry", id: row.enquiryId })
        .catch((e) => console.error("[notify]", e)),
    );
  } catch (err) {
    return { error: errorMessage(err) };
  }
  redirect(`/enquiries/${newId}`);
}

export async function updateEnquiry(_: ActionState, fd: FormData): Promise<ActionState> {
  await requireUser();
  try {
    const enquiryId = id(fd.get("id"));
    const status = oneOf(fd, "status", STATUSES);
    const followUp = dateStr(fd, "follow_up_date");
    if (status === "follow_up" && !followUp) return { error: "Pick a follow-up date." };
    const assigned = str(fd, "assigned_to") ? id(fd.get("assigned_to")) : null;
    const notes = str(fd, "notes");
    const updated = await queryOne(
      `UPDATE crm.enquiries SET status = $2, follow_up_date = $3, assigned_to = $4, notes = $5, updated_at = now()
        WHERE id = $1 AND status <> 'paid' RETURNING id`,
      [enquiryId, status, followUp, assigned, notes],
    );
    if (!updated) return { error: "This enquiry is already paid and can't be changed here." };
    revalidatePath(`/enquiries/${enquiryId}`);
    return { ok: "Saved." };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

// Main flow: enquiry -> payment -> booking, in one transaction.
export async function markPaid(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser();
  let bookingId: number;
  try {
    const enquiryId = id(fd.get("enquiry_id"));
    const total = num(fd, "total_amount", { required: true, min: 0 })!;
    const amount = num(fd, "amount", { required: true, min: 0.01 })!;
    if (amount > total) return { error: "Amount paid can't be more than the total." };
    const method = oneOf(fd, "method", METHODS);
    const reference = str(fd, "reference", { max: 120 });
    const startDate = dateStr(fd, "start_date", { required: true })!;
    const endDate = dateStr(fd, "end_date");
    if (endDate && endDate < startDate) return { error: "End date must be after the start date." };
    const packageId = str(fd, "package_id") ? id(fd.get("package_id")) : null;

    const res = await transaction(async (c) => {
      // Lock the enquiry so two clicks can't create two bookings.
      const { rows: [e] } = await c.query<{ customer_id: string; destination: string; pax: number; status: string; name: string; phone: string; email: string | null }>(
        `SELECT e.customer_id, e.destination, e.pax, e.status, cu.name, cu.phone, cu.email
           FROM crm.enquiries e JOIN crm.customers cu ON cu.id = e.customer_id
          WHERE e.id = $1 FOR UPDATE OF e`,
        [enquiryId],
      );
      if (!e) throw Object.assign(new Error("Enquiry not found"), { code: "NOTFOUND" });
      if (e.status === "paid") throw Object.assign(new Error("Already paid"), { code: "23505" });
      const { rows: [b] } = await c.query<{ id: string }>(
        `INSERT INTO ops.bookings (enquiry_id, customer_id, package_id, destination, start_date, end_date, pax, total_amount, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [enquiryId, e.customer_id, packageId, e.destination, startDate, endDate, e.pax, total, user.id],
      );
      await c.query(
        `INSERT INTO finance.payments (booking_id, amount, method, reference, received_by) VALUES ($1,$2,$3,$4,$5)`,
        [b.id, amount, method, reference, user.id],
      );
      await c.query(`UPDATE crm.enquiries SET status = 'paid', updated_at = now() WHERE id = $1`, [enquiryId]);
      return { bookingId: Number(b.id), ...e };
    });
    bookingId = res.bookingId;
    after(() =>
      notify("payment_received", { name: res.name, phone: res.phone, email: res.email },
        { amount: money(amount), destination: res.destination, date: date(startDate), booking: String(res.bookingId) },
        { type: "booking", id: res.bookingId })
        .catch((e) => console.error("[notify]", e)),
    );
  } catch (err) {
    return { error: errorMessage(err) };
  }
  redirect(`/bookings/${bookingId}`);
}

// Optional quotation step.
export async function addQuotation(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser();
  try {
    const enquiryId = id(fd.get("enquiry_id"));
    const title = str(fd, "title", { required: true, max: 160 })!;
    const amount = num(fd, "amount", { required: true, min: 0 })!;
    const details = str(fd, "details");
    await query(
      `INSERT INTO crm.quotations (enquiry_id, title, amount, details, created_by) VALUES ($1,$2,$3,$4,$5)`,
      [enquiryId, title, amount, details, user.id],
    );
    revalidatePath(`/enquiries/${enquiryId}`);
    return { ok: "Quotation added." };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

export async function setQuotationStatus(fd: FormData) {
  await requireUser();
  const qid = id(fd.get("id"));
  const status = oneOf(fd, "status", ["draft", "sent", "approved", "rejected"] as const);
  const row = await queryOne<{ enquiry_id: string }>(
    "UPDATE crm.quotations SET status = $2 WHERE id = $1 RETURNING enquiry_id",
    [qid, status],
  );
  if (row) revalidatePath(`/enquiries/${row.enquiry_id}`);
  revalidatePath("/quotations");
}
