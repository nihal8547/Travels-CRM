import { api, isoDate, list, pageParams } from "@/lib/api";
import { query } from "@/lib/db";

// GET /api/v1/payments?from=YYYY-MM-DD&to=YYYY-MM-DD&limit=&offset=
export const GET = api("read", async (req) => {
  const url = new URL(req.url);
  const { limit, offset } = pageParams(url);
  const rows = await query(
    `SELECT p.id, p.booking_id, b.customer_id, c.name, p.amount, p.method, p.reference, p.paid_at
       FROM finance.payments p JOIN ops.bookings b ON b.id = p.booking_id JOIN crm.customers c ON c.id = b.customer_id
      WHERE ($1::date IS NULL OR p.paid_at::date >= $1) AND ($2::date IS NULL OR p.paid_at::date <= $2)
      ORDER BY p.paid_at DESC LIMIT $3 OFFSET $4`,
    [isoDate(url, "from"), isoDate(url, "to"), limit + 1, offset]);
  return list(rows, limit, offset);
});
