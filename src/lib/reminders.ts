import "server-only";
import { query } from "./db";
import { notify } from "./notify";
import { date, todayISO } from "./format";

// Sends trip reminders (2 days before) and passport expiry reminders (60 days before).
// Rows that already have a "sent" log entry are skipped, so running it twice is safe.
export async function runReminders() {
  const today = todayISO();
  const [trips, passports] = await Promise.all([
    query<{ id: string; name: string; phone: string; email: string | null; destination: string; start_date: string }>(
      `SELECT b.id, c.name, c.phone, c.email, b.destination, b.start_date::text
         FROM ops.bookings b JOIN crm.customers c ON c.id = b.customer_id
        WHERE b.status = 'confirmed' AND b.start_date = $1::date + 2
          AND NOT EXISTS (SELECT 1 FROM notify.log l WHERE l.event = 'trip_reminder' AND l.ref_type = 'booking' AND l.ref_id = b.id AND l.status = 'sent')
        LIMIT 500`, [today]),
    query<{ id: string; name: string; phone: string; email: string | null; passport_expiry: string }>(
      `SELECT c.id, c.name, c.phone, c.email, c.passport_expiry::text FROM crm.customers c
        WHERE c.passport_expiry BETWEEN $1::date AND $1::date + 60
          AND NOT EXISTS (SELECT 1 FROM notify.log l WHERE l.event = 'passport_expiry' AND l.ref_type = 'customer' AND l.ref_id = c.id AND l.status = 'sent')
        LIMIT 500`, [today]),
  ]);
  // Sent one after another to stay gentle on the WhatsApp/email provider.
  for (const t of trips) {
    await notify("trip_reminder", t, { destination: t.destination, date: date(t.start_date) }, { type: "booking", id: Number(t.id) });
  }
  for (const p of passports) {
    await notify("passport_expiry", p, { date: date(p.passport_expiry) }, { type: "customer", id: Number(p.id) });
  }
  return { trips: trips.length, passports: passports.length };
}
