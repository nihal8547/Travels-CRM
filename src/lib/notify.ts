import "server-only";
import { query, queryOne } from "./db";

export type NotifyEvent = "enquiry_received" | "payment_received" | "trip_reminder" | "passport_expiry";
type Channel = "whatsapp" | "email";

type Target = { name: string; phone?: string | null; email?: string | null };
type Ref = { type: string; id: number };

function fill(template: string, vars: Record<string, string>) {
  return template.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? "");
}

// Sends one message through the webhook in NOTIFY_WEBHOOK_URL (for example an
// n8n workflow that forwards to WhatsApp and email). Every attempt is logged.
async function deliver(channel: Channel, recipient: string, message: string, event: NotifyEvent, ref: Ref) {
  const url = process.env.NOTIFY_WEBHOOK_URL;
  let status: "sent" | "failed" | "skipped" = "skipped";
  let error: string | null = "NOTIFY_WEBHOOK_URL is not configured";
  if (url) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(process.env.NOTIFY_WEBHOOK_TOKEN ? { authorization: `Bearer ${process.env.NOTIFY_WEBHOOK_TOKEN}` } : {}),
        },
        body: JSON.stringify({ channel, to: recipient, message, event }),
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      });
      status = res.ok ? "sent" : "failed";
      error = res.ok ? null : `Webhook responded ${res.status}`;
    } catch (e) {
      status = "failed";
      error = e instanceof Error ? e.message : "Unknown error";
    }
  }
  // ON CONFLICT: the unique index stops a reminder being logged as sent twice.
  await query(
    `INSERT INTO notify.log (event, channel, recipient, message, status, error, ref_type, ref_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING`,
    [event, channel, recipient, message, status, error, ref.type, ref.id],
  );
  return status;
}

export async function notify(event: NotifyEvent, to: Target, vars: Record<string, string>, ref: Ref) {
  const setting = await queryOne<{ enabled: boolean; template: string }>(
    "SELECT enabled, template FROM notify.settings WHERE event = $1",
    [event],
  );
  if (!setting?.enabled) return;
  const message = fill(setting.template, { name: to.name, ...vars });
  const jobs: Promise<unknown>[] = [];
  if (to.phone) jobs.push(deliver("whatsapp", to.phone, message, event, ref));
  if (to.email) jobs.push(deliver("email", to.email, message, event, ref));
  await Promise.allSettled(jobs);
}
