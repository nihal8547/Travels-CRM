import { api, isoDate } from "@/lib/api";
import { query } from "@/lib/db";
import { todayISO } from "@/lib/format";

// GET /api/v1/operations?date=YYYY-MM-DD (default today)
export const GET = api("read", async (req) => {
  const day = isoDate(new URL(req.url), "date") ?? todayISO();
  const rows = await query(
    `SELECT o.id, o.booking_id, o.op_date::text, o.op_time::text, o.type, o.title, o.status, o.assigned_to, u.name AS assigned_name, o.vendor_id, v.name AS vendor_name
       FROM ops.operations o LEFT JOIN auth.users u ON u.id = o.assigned_to LEFT JOIN ops.vendors v ON v.id = o.vendor_id
      WHERE o.op_date = $1 ORDER BY o.op_time NULLS LAST, o.id LIMIT 500`, [day]);
  return Response.json({ data: rows, date: day });
});
