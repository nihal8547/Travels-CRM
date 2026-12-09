import { timingSafeEqual } from "node:crypto";
import { query } from "@/lib/db";
import { getConfig } from "@/lib/config";
import { todayISO } from "@/lib/format";

// Nightly catch-up for the n8n WhatsApp automation: returns every upcoming confirmed
// booking (and customers whose passport expires soon) as events, so anything n8n
// missed (for example while it was down) is planned again. Safe to call repeatedly.
// GET /api/automation/sync   header x-travels-secret: <AUTOMATION_SECRET>
export async function GET(req: Request) {
  const { automation_secret: secret } = await getConfig(["automation_secret"]);
  const given = req.headers.get("x-travels-secret") ?? "";
  const ok = !!secret && given.length === secret.length && timingSafeEqual(Buffer.from(given), Buffer.from(secret));
  if (!ok) return Response.json({ error: "unauthorized" }, { status: 401 });

  const tz = process.env.APP_TIMEZONE ?? "Asia/Qatar";
  const today = todayISO();
  const [bookings, customers] = await Promise.all([
    query<{ event: unknown }>(
      `SELECT jsonb_build_object('event_id', 'sync:' || $1 || ':b:' || b.id, 'type', 'sync',
         'customer', jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone, 'email', c.email, 'passport_expiry', c.passport_expiry),
         'booking', jsonb_build_object('id', b.id, 'destination', b.destination, 'start_date', b.start_date, 'end_date', b.end_date,
           'pax', b.pax, 'total', b.total_amount, 'status', b.status,
           'paid', (SELECT coalesce(sum(p.amount), 0) FROM finance.money p WHERE p.booking_id = b.id),
           'traveller_name', b.traveller_name,
           'pickup_at', (SELECT (o.op_date + o.op_time) AT TIME ZONE $2 FROM ops.operations o
                          WHERE o.booking_id = b.id AND o.type = 'pickup' AND o.op_time IS NOT NULL
                          ORDER BY o.op_date, o.op_time LIMIT 1))) AS event
         FROM ops.bookings b JOIN crm.customers c ON c.id = b.customer_id
        WHERE b.status = 'confirmed' AND coalesce(b.end_date, b.start_date) >= $1::date - 2 AND b.start_date <= $1::date + 365
        ORDER BY b.start_date LIMIT 2000`, [today, tz]),
    query<{ event: unknown }>(
      `SELECT jsonb_build_object('event_id', 'sync:' || $1 || ':c:' || c.id, 'type', 'sync',
         'customer', jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone, 'email', c.email, 'passport_expiry', c.passport_expiry)) AS event
         FROM crm.customers c
        WHERE c.passport_expiry BETWEEN $1::date AND $1::date + 70
        ORDER BY c.passport_expiry LIMIT 2000`, [today]),
  ]);
  return Response.json({ date: today, events: [...bookings, ...customers].map((r) => r.event) });
}
