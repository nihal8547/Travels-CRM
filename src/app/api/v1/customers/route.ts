import { api, list, pageParams, param } from "@/lib/api";
import { query } from "@/lib/db";

// GET /api/v1/customers?q=&limit=&offset=
export const GET = api("read", async (req) => {
  const url = new URL(req.url);
  const { limit, offset } = pageParams(url);
  const q = param(url, "q");
  const rows = await query(
    `SELECT id, name, phone, email, nationality, passport_no, passport_expiry::text, notes, created_at
       FROM crm.customers
      WHERE ($1::text IS NULL OR name ILIKE '%' || $1 || '%' OR phone ILIKE '%' || $1 || '%' OR email ILIKE '%' || $1 || '%')
      ORDER BY created_at DESC LIMIT $2 OFFSET $3`, [q, limit + 1, offset]);
  return list(rows, limit, offset);
});
