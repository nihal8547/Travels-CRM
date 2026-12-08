import { api, list, pageParams, param, readBody } from "@/lib/api";
import { query } from "@/lib/db";
import * as svc from "@/lib/services/enquiries";

import { STATUSES } from "@/lib/services/enquiries";
import { logActivity, apiActor } from "@/lib/audit";

// GET /api/v1/enquiries?status=&q=&limit=&offset=
export const GET = api("read", async (req) => {
  const url = new URL(req.url);
  const { limit, offset } = pageParams(url);
  const status = param(url, "status");
  const q = param(url, "q");
  const rows = await query(
    `SELECT e.id, e.customer_id, c.name, c.phone, c.email, e.destination, e.travel_date::text, e.pax, e.budget, e.source,
            e.status, e.assigned_to, e.follow_up_date::text, e.notes, e.created_at, e.updated_at
       FROM crm.enquiries e JOIN crm.customers c ON c.id = e.customer_id
      WHERE ($1::text IS NULL OR e.status = $1)
        AND ($2::text IS NULL OR c.name ILIKE '%' || $2 || '%' OR c.phone ILIKE '%' || $2 || '%' OR e.destination ILIKE '%' || $2 || '%')
      ORDER BY e.created_at DESC LIMIT $3 OFFSET $4`,
    [status && (STATUSES as readonly string[]).includes(status) ? status : null, q, limit + 1, offset]);
  return list(rows, limit, offset);
});

// POST /api/v1/enquiries — create an enquiry (customer found or created by phone)
export const POST = api("write", async (req, client) => {
  const fd = await readBody(req);
  const row = await svc.createEnquiry(fd, client.actorId);
  logActivity(apiActor(client), "create", "enquiry", row.id, `Created enquiry #${row.id} for ${fd.get("name")} (${fd.get("destination")})`);
  return Response.json({ data: row }, { status: 201 });
});
