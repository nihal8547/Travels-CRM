import "server-only";
import { query, queryOne } from "../db";
import { str, oneOf, FormError } from "../forms";

export const NOTE_KINDS = ["note", "call", "whatsapp", "email", "meeting"] as const;
export type NoteKind = (typeof NOTE_KINDS)[number];
export type Target = { enquiryId?: number; bookingId?: number; customerId?: number };
export type TimelineItem = { key: string; at: string; who: string | null; kind: NoteKind | "activity"; text: string };

// Adds a note. The customer is taken from the lead or trip, so the customer
// page always shows every note, wherever it was written.
export async function addNote(t: Target, fd: FormData, actorId: number) {
  const body = str(fd, "body", { required: true, max: 4000 })!;
  const kind = oneOf(fd, "kind", NOTE_KINDS, "note");
  const owner = t.enquiryId
    ? await queryOne<{ customer_id: string }>("SELECT customer_id FROM crm.enquiries WHERE id = $1", [t.enquiryId])
    : t.bookingId
      ? await queryOne<{ customer_id: string }>("SELECT customer_id FROM ops.bookings WHERE id = $1", [t.bookingId])
      : await queryOne<{ customer_id: string }>("SELECT id AS customer_id FROM crm.customers WHERE id = $1", [t.customerId ?? 0]);
  if (!owner) throw new FormError("Not found.");
  await query(
    `INSERT INTO crm.notes (customer_id, enquiry_id, booking_id, kind, body, created_by) VALUES ($1, $2, $3, $4, $5, $6)`,
    [owner.customer_id, t.enquiryId ?? null, t.bookingId ?? null, kind, body, actorId]);
  return { customerId: Number(owner.customer_id), kind };
}

// Notes plus the activity log for one lead, trip or customer, newest first.
// A trip also shows its lead's history, and a customer shows everything.
export async function timeline(t: Target, limit = 40): Promise<TimelineItem[]> {
  const rows = await query<{ key: string; at: string; who: string | null; kind: string; text: string }>(
    `WITH scope AS (
       SELECT $1::bigint AS enquiry_id, $2::bigint AS booking_id, $3::bigint AS customer_id,
              (SELECT enquiry_id FROM ops.bookings WHERE id = $2) AS trip_enquiry
     )
     SELECT 'n' || n.id AS key, n.created_at::text AS at, u.name AS who, n.kind, n.body AS text
       FROM crm.notes n CROSS JOIN scope s LEFT JOIN auth.users u ON u.id = n.created_by
      WHERE n.enquiry_id = s.enquiry_id OR n.booking_id = s.booking_id OR n.enquiry_id = s.trip_enquiry OR n.customer_id = s.customer_id
     UNION ALL
     SELECT 'a' || a.id, a.at::text, a.actor, 'activity', a.summary
       FROM audit.log a CROSS JOIN scope s
      WHERE a.action <> 'note' AND ((a.entity = 'enquiry' AND a.entity_id IN (s.enquiry_id, s.trip_enquiry))
         OR (a.entity = 'booking' AND a.entity_id = s.booking_id)
         OR (a.entity = 'customer' AND a.entity_id = s.customer_id)
         OR (s.customer_id IS NOT NULL AND (
              (a.entity = 'enquiry' AND a.entity_id IN (SELECT id FROM crm.enquiries WHERE customer_id = s.customer_id))
           OR (a.entity = 'booking' AND a.entity_id IN (SELECT id FROM ops.bookings WHERE customer_id = s.customer_id)))))
     ORDER BY at DESC LIMIT $4`,
    [t.enquiryId ?? null, t.bookingId ?? null, t.customerId ?? null, limit]);
  return rows as TimelineItem[];
}
