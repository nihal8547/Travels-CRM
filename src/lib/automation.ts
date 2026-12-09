import "server-only";
import { randomUUID } from "node:crypto";
import { queryOne } from "./db";
import { getConfig } from "./config";
import { invoicePdf } from "./pdf";

// WhatsApp and email automation runs in n8n (Evolution API for WhatsApp) with its own
// database. The CRM only tells n8n what happened; n8n plans and sends every message.
// Connection: Settings > Integrations (or AUTOMATION_URL / AUTOMATION_SECRET in .env).
//   POST {AUTOMATION_URL}/events   one event (enquiry, payment, booking change)
//   POST {AUTOMATION_URL}/control  WhatsApp connection, settings, templates, history
// Every request carries the shared secret in the x-travels-secret header.

export type AutomationEvent =
  | "enquiry.created" | "payment.received" | "booking.created" | "booking.updated"
  | "booking.cancelled" | "customer.updated" | "invoice.send";

// Events whose WhatsApp message carries the booking's invoice PDF.
const WITH_INVOICE = new Set<string>(["payment.received", "booking.created", "invoice.send"]);

export class AutomationError extends Error {}

async function connection() {
  const cfg = await getConfig(["automation_url", "automation_secret"]);
  if (!cfg.automation_url || !cfg.automation_secret) return null;
  return { url: cfg.automation_url.replace(/\/+$/, ""), secret: cfg.automation_secret };
}

async function post(path: "events" | "control", body: unknown, timeoutMs = 10_000) {
  const conn = await connection();
  if (!conn) throw new AutomationError("WhatsApp automation is not connected yet (Settings > Integrations).");
  let res: Response;
  try {
    res = await fetch(`${conn.url}/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-travels-secret": conn.secret },
      body: JSON.stringify(body),
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
  } catch (e) {
    if (e instanceof Error && e.name === "TimeoutError") throw e;
    const cause = e instanceof Error && e.cause instanceof Error ? e.cause.message : e instanceof Error ? e.message : String(e);
    throw new AutomationError(`Could not reach ${conn.url.replace(/^https?:\/\//, "").split("/")[0]} (${cause}). Check the n8n URL in Settings > Integrations and that this server has internet access.`);
  }
  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (!res.ok) {
    const hint =
      res.status === 401 || res.status === 403 ? "the secret does not match the one in n8n (credential \"Travels CRM Secret\")"
      : res.status === 404 ? "the n8n workflow is not active or the URL is wrong (it should end in /webhook/travels)"
      : res.status >= 300 && res.status < 400 ? "the URL redirects; use the exact https URL"
      : "n8n returned an error";
    throw new AutomationError(`n8n answered ${res.status}: ${hint}.`);
  }
  return data;
}

// Customer, trip and payment details in the shape the n8n database expects.
const CUSTOMER_SQL = `jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone, 'email', c.email, 'passport_expiry', c.passport_expiry)`;
const BOOKING_SQL = `jsonb_build_object('id', b.id, 'destination', b.destination, 'start_date', b.start_date, 'end_date', b.end_date,
  'pax', b.pax, 'total', b.total_amount, 'status', b.status,
  'paid', (SELECT coalesce(sum(p.amount), 0) FROM finance.money p WHERE p.booking_id = b.id),
  'traveller_name', b.traveller_name,
  -- Earliest pickup task with a time, in the business time zone. Marking it done does not change it,
  -- so ticking off a pickup never sends the traveller a "trip updated" message.
  'pickup_at', (SELECT (o.op_date + o.op_time) AT TIME ZONE $2 FROM ops.operations o
                 WHERE o.booking_id = b.id AND o.type = 'pickup' AND o.op_time IS NOT NULL
                 ORDER BY o.op_date, o.op_time LIMIT 1))`;

export async function buildPayload(type: AutomationEvent | "sync", ref: { bookingId?: number; customerId?: number; enquiryId?: number }) {
  const tz = process.env.APP_TIMEZONE ?? "Asia/Qatar";
  let row: { customer: unknown; booking?: unknown; enquiry?: unknown } | null = null;
  if (ref.bookingId) {
    row = await queryOne(`SELECT ${CUSTOMER_SQL} AS customer, ${BOOKING_SQL} AS booking
      FROM ops.bookings b JOIN crm.customers c ON c.id = b.customer_id WHERE b.id = $1`, [ref.bookingId, tz]);
  } else if (ref.enquiryId) {
    row = await queryOne(`SELECT ${CUSTOMER_SQL} AS customer,
        jsonb_build_object('id', e.id, 'destination', e.destination, 'notes', left(e.notes, 300)) AS enquiry
      FROM crm.enquiries e JOIN crm.customers c ON c.id = e.customer_id WHERE e.id = $1`, [ref.enquiryId]);
  } else if (ref.customerId) {
    row = await queryOne(`SELECT ${CUSTOMER_SQL} AS customer FROM crm.customers c WHERE c.id = $1`, [ref.customerId]);
  }
  if (!row) return null;
  // The invoice travels inside the event (base64), so n8n never needs to reach the CRM to fetch it.
  let invoice: { file_name: string; base64: string } | undefined;
  if (ref.bookingId && WITH_INVOICE.has(type)) {
    const pdf = await invoicePdf(ref.bookingId);
    if (pdf) invoice = { file_name: pdf.fileName, base64: Buffer.from(pdf.bytes).toString("base64") };
  }
  return { event_id: randomUUID(), type, ...row, ...(invoice ? { invoice } : {}) };
}

// Call inside after(): never blocks the user. One retry with the same event_id,
// which n8n ignores if the first attempt did arrive.
export async function sendAutomationEvent(type: AutomationEvent, ref: { bookingId?: number; customerId?: number; enquiryId?: number }) {
  if (!(await connection())) return;
  const payload = await buildPayload(type, ref);
  if (!payload) return;
  try {
    await post("events", payload);
  } catch {
    await new Promise((r) => setTimeout(r, 3000));
    try { await post("events", payload); } catch (e2) {
      console.error(`[automation] ${type} not delivered (the nightly sync will catch up):`, e2 instanceof Error ? e2.message : e2);
    }
  }
}

// "Send invoice on WhatsApp" button: waits for n8n and reports how many messages were queued.
export async function sendInvoiceNow(bookingId: number) {
  const payload = await buildPayload("invoice.send", { bookingId });
  if (!payload) throw new AutomationError("Booking not found.");
  const r = (await post("events", payload)) as { r?: { ok?: boolean; queued?: number; error?: string } } | null;
  const res = r?.r ?? (r as { ok?: boolean; queued?: number; error?: string } | null);
  if (!res?.ok) throw new AutomationError(res?.error ?? "n8n did not accept the invoice.");
  return res.queued ?? 0;
}

export type ControlAction = "status" | "connect" | "disconnect" | "test" | "config" | "save_settings" | "save_template" | "history";

export async function automationControl<T = Record<string, unknown>>(action: ControlAction, extra: Record<string, unknown> = {}): Promise<T> {
  return (await post("control", { action, ...extra }, 20_000)) as T;
}

export async function automationConnected() {
  return !!(await connection());
}
