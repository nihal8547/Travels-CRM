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
              b.pax, b.total_amount, b.status, b.traveller_name, b.cancel_reason, b.notes, b.created_at,
              m.paid, m.refunded, m.balance
         FROM ops.bookings b JOIN ops.booking_money m ON m.id = b.id JOIN crm.customers c ON c.id = b.customer_id WHERE b.id = $1`, [id]),
    query("SELECT id, kind, amount, method, reference, paid_at, voided_at, void_reason FROM finance.payments WHERE booking_id = $1 ORDER BY paid_at", [id]),
    query("SELECT id, op_date::text, op_time::text, type, title, status, assigned_to, vendor_id FROM ops.operations WHERE booking_id = $1 ORDER BY op_date, op_time", [id]),
  ]);
  if (!b) notFound();
  return Response.json({ data: { ...b, payments, operations } });
});

// PATCH /api/v1/bookings/:id — { status: confirmed|completed|cancelled, cancel_reason?, refund_amount?, refund_method? }
export const PATCH = api<Ctx>("write", async (req, client, ctx) => {
  const id = idParam((await ctx.params).id);
  const body = await readBody(req);
  const status = oneOf(body, "status", svc.BOOKING_STATUSES);
  if (status === "cancelled") {
    if (!body.get("cancel_reason")) body.set("cancel_reason", "Cancelled through the API");
    const r = await svc.cancelBooking(id, body, client.actorId);
    logActivity(apiActor(client), "status", "booking", id, `Booking #${id} cancelled: ${body.get("cancel_reason")}`, { refund: r.refund, kept: r.kept });
    return Response.json({ data: { id, status, refund: r.refund, kept: r.kept } });
  }
  await svc.setBookingStatus(id, status);
  logActivity(apiActor(client), "status", "booking", id, `Booking #${id} marked ${status}`);
  return Response.json({ data: { id, status } });
});
