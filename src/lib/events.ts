import "server-only";
import { createHmac } from "node:crypto";
import { query } from "./db";

export const EVENTS = [
  "enquiry.created",
  "enquiry.updated",
  "enquiry.paid",
  "payment.received",
  "booking.status_changed",
  "visa.status_changed",
] as const;
export type AppEvent = (typeof EVENTS)[number];

type Hook = { id: string; url: string; secret: string };

export function sign(secret: string, body: string) {
  return "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
}

// Posts one event to one webhook and records the result on the webhook row.
export async function sendToHook(hook: Hook, event: AppEvent | "ping", data: unknown) {
  const body = JSON.stringify({ event, created_at: new Date().toISOString(), data });
  let status = "failed";
  let error: string | null = null;
  try {
    const res = await fetch(hook.url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "user-agent": "TravelDesk-Webhooks/1.0",
        "x-traveldesk-event": event,
        "x-traveldesk-signature": sign(hook.secret, body),
      },
      body,
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    status = res.ok ? "ok" : "failed";
    if (!res.ok) error = `Responded ${res.status}`;
  } catch (e) {
    error = e instanceof Error ? e.message : "Unknown error";
  }
  await query("UPDATE notify.webhooks SET last_status = $2, last_error = $3, last_at = now() WHERE id = $1", [hook.id, status, error]);
  return { status, error };
}

// Sends the event to every active webhook that listens for it.
// Call inside after() so the user never waits for other apps.
export async function emit(event: AppEvent, data: unknown) {
  const hooks = await query<Hook>(
    "SELECT id, url, secret FROM notify.webhooks WHERE active AND $1 = ANY(events)", [event]);
  await Promise.allSettled(hooks.map((h) => sendToHook(h, event, data)));
}
