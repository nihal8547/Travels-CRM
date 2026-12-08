import { timingSafeEqual } from "node:crypto";
import { runReminders } from "@/lib/reminders";

// Call once a day, e.g. from n8n or cron:
//   curl -H "authorization: Bearer $CRON_SECRET" https://your-site/api/cron/reminders
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const given = req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  const ok = !!secret && given.length === secret.length && timingSafeEqual(Buffer.from(given), Buffer.from(secret));
  if (!ok) return Response.json({ error: "unauthorized" }, { status: 401 });
  const result = await runReminders();
  return Response.json({ ok: true, ...result });
}
