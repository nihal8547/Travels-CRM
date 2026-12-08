import { api } from "@/lib/api";
import { query } from "@/lib/db";

// GET /api/v1/packages — active packages and prices (cost is not shared)
export const GET = api("read", async () => {
  const rows = await query("SELECT id, name, destination, days, price, description FROM ops.packages WHERE active ORDER BY name LIMIT 500");
  return Response.json({ data: rows });
});
