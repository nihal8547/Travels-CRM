import { api, idParam, notFound, readBody } from "@/lib/api";
import { query, queryOne } from "@/lib/db";
import * as svc from "@/lib/services/enquiries";

type Ctx = RouteContext<"/api/v1/enquiries/[id]">;

// GET /api/v1/enquiries/:id
export const GET = api<Ctx>("read", async (_req, _c, ctx) => {
  const id = idParam((await ctx.params).id);
  const [e, quotations, booking] = await Promise.all([
    queryOne(
      `SELECT e.id, e.customer_id, c.name, c.phone, c.email, e.destination, e.travel_date::text, e.pax, e.budget, e.source,
              e.status, e.assigned_to, e.follow_up_date::text, e.notes, e.created_at, e.updated_at
         FROM crm.enquiries e JOIN crm.customers c ON c.id = e.customer_id WHERE e.id = $1`, [id]),
    query("SELECT id, title, amount, details, status, created_at FROM crm.quotations WHERE enquiry_id = $1 ORDER BY created_at", [id]),
    queryOne<{ id: string }>("SELECT id FROM ops.bookings WHERE enquiry_id = $1", [id]),
  ]);
  if (!e) notFound();
  return Response.json({ data: { ...e, booking_id: booking ? Number(booking.id) : null, quotations } });
});

// PATCH /api/v1/enquiries/:id — { status: new|follow_up|confirmed|cancelled, follow_up_date, assigned_to, notes }
export const PATCH = api<Ctx>("write", async (req, _c, ctx) => {
  const id = idParam((await ctx.params).id);
  await svc.updateEnquiry(id, await readBody(req));
  return Response.json({ data: { id } });
});
