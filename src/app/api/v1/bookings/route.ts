import { api, isoDate, list, pageParams, param } from "@/lib/api";
import { query } from "@/lib/db";

// GET /api/v1/bookings?status=&from=&to=&limit=&offset=   (from/to filter the start date)
export const GET = api("read", async (req) => {
  const url = new URL(req.url);
  const { limit, offset } = pageParams(url);
  const status = param(url, "status");
  const rows = await query(
    `SELECT b.id, b.enquiry_id, b.customer_id, c.name, c.phone, b.package_id, b.destination, b.start_date::text, b.end_date::text,
            b.pax, b.total_amount, coalesce(p.paid,0) AS paid, b.total_amount - coalesce(p.paid,0) AS balance, b.status, b.created_at
       FROM ops.bookings b JOIN crm.customers c ON c.id = b.customer_id
       LEFT JOIN (SELECT booking_id, sum(amount) AS paid FROM finance.payments GROUP BY booking_id) p ON p.booking_id = b.id
      WHERE ($1::text IS NULL OR b.status = $1)
        AND ($2::date IS NULL OR b.start_date >= $2) AND ($3::date IS NULL OR b.start_date <= $3)
      ORDER BY b.start_date DESC LIMIT $4 OFFSET $5`,
    [status && ["confirmed", "completed", "cancelled"].includes(status) ? status : null, isoDate(url, "from"), isoDate(url, "to"), limit + 1, offset]);
  return list(rows, limit, offset);
});
