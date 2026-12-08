import { api, idParam, readBody } from "@/lib/api";
import * as svc from "@/lib/services/enquiries";

// POST /api/v1/enquiries/:id/pay — record payment and create the booking in one step
// { total_amount, amount, method, reference?, start_date, end_date?, package_id? }
export const POST = api<RouteContext<"/api/v1/enquiries/[id]/pay">>("write", async (req, client, ctx) => {
  const id = idParam((await ctx.params).id);
  const res = await svc.markPaid(id, await readBody(req), client.actorId);
  return Response.json({ data: res }, { status: 201 });
});
