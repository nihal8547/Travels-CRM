import { api, idParam, notFound } from "@/lib/api";
import { query, queryOne } from "@/lib/db";

// GET /api/v1/customers/:id — profile with enquiries and bookings
export const GET = api<RouteContext<"/api/v1/customers/[id]">>("read", async (_req, _c, ctx) => {
  const id = idParam((await ctx.params).id);
  const [c, enquiries, bookings] = await Promise.all([
    queryOne("SELECT id, name, phone, email, nationality, passport_no, passport_expiry::text, notes, created_at FROM crm.customers WHERE id = $1", [id]),
    query("SELECT id, destination, travel_date::text, status, created_at FROM crm.enquiries WHERE customer_id = $1 ORDER BY created_at DESC LIMIT 100", [id]),
    query("SELECT id, destination, start_date::text, end_date::text, total_amount, status FROM ops.bookings WHERE customer_id = $1 ORDER BY start_date DESC LIMIT 100", [id]),
  ]);
  if (!c) notFound();
  return Response.json({ data: { ...c, enquiries, bookings } });
});
