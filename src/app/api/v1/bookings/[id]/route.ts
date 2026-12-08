import { api, idParam, notFound, readBody } from "@/lib/api";
import { query, queryOne } from "@/lib/db";
import { oneOf } from "@/lib/forms";
import * as svc from "@/lib/services/bookings";
import { logActivity, apiActor } from "@/lib/audit";

type Ctx = RouteContext<"/api/v1/bookings/[id]">;

// GET /api/v1/bookings/:id — booking with payments and operations
export const GET = api<Ctx>("read", async (_req, _c, ctx) => {
  const id = idParam((await ctx.params).id);
  const [b, payments, operations] = await Promise.all([
    queryOne(
      `SELECT b.id, b.enquiry_id, b.customer_id, c.name, c.phone, b.package_id, b.destination, b.start_date::text, b.end_date::text,
              b.pax, b.total_amount, b.status, b.notes, b.created_at
         FROM ops.bookings b JOIN crm.customers c ON c.id = b.customer_id WHERE b.id = $1`, [id]),
    query("SELECT id, amount, method, reference, paid_at FROM finance.payments WHERE booking_id = $1 ORDER BY paid_at", [id]),
    query("SELECT id, op_date::text, op_time::text, type, title, status, assigned_to, vendor_id FROM ops.operations WHERE booking_id = $1 ORDER BY op_date, op_time", [id]),
  ]);
  if (!b) notFound();
  const paid = (payments as { amount: string }[]).reduce((s, p) => s + Number(p.amount), 0);
  return Response.json({ data: { ...b, paid, balance: Number((b as { total_amount: string }).total_amount) - paid, payments, operations } });
});

// PATCH /api/v1/bookings/:id — { status: confirmed|completed|cancelled }
export const PATCH = api<Ctx>("write", async (req, client, ctx) => {
  const id = idParam((await ctx.params).id);
  const status = oneOf(await readBody(req), "status", svc.BOOKING_STATUSES);
  await svc.setBookingStatus(id, status);
  logActivity(apiActor(client), "status", "booking", id, `Booking #${id} marked ${status}`);
  return Response.json({ data: { id, status } });
});
