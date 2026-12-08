import { api, idParam, readBody } from "@/lib/api";
import * as svc from "@/lib/services/bookings";

// POST /api/v1/bookings/:id/payments — { amount, method, reference? }
export const POST = api<RouteContext<"/api/v1/bookings/[id]/payments">>("write", async (req, client, ctx) => {
  const id = idParam((await ctx.params).id);
  const res = await svc.addPayment(id, await readBody(req), client.actorId);
  return Response.json({ data: res }, { status: 201 });
});
