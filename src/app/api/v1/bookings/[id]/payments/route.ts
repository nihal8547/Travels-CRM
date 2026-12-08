import { api, idParam, readBody } from "@/lib/api";
import * as svc from "@/lib/services/bookings";
import { logActivity, apiActor } from "@/lib/audit";

// POST /api/v1/bookings/:id/payments — { amount, method, reference? }
export const POST = api<RouteContext<"/api/v1/bookings/[id]/payments">>("write", async (req, client, ctx) => {
  const id = idParam((await ctx.params).id);
  const fd = await readBody(req);
  const res = await svc.addPayment(id, fd, client.actorId);
  logActivity(apiActor(client), "payment", "booking", id, `Recorded payment of ${fd.get("amount")} on booking #${id}`, { payment_id: res.payment_id });
  return Response.json({ data: res }, { status: 201 });
});
