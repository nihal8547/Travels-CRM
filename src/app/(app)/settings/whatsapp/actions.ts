"use server";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/dal";
import { automationControl, AutomationError } from "@/lib/automation";
import { str, errorMessage, FormError, type ActionState } from "@/lib/forms";

export type WaState = { ok?: boolean; state?: string; number?: string | null; qrBase64?: string | null; pairingCode?: string | null; error?: string };

function failMessage(e: unknown) {
  if (e instanceof AutomationError) return e.message;
  if (e instanceof Error && e.name === "TimeoutError") return "The automation server did not answer in time. Try again.";
  return errorMessage(e);
}

export async function whatsappStatus(): Promise<WaState> {
  await requirePermission("whatsapp.manage");
  try { return await automationControl<WaState>("status"); } catch (e) { return { error: failMessage(e) }; }
}

// Creates the WhatsApp session if needed and returns a QR code to scan.
export async function whatsappConnect(): Promise<WaState> {
  await requirePermission("whatsapp.manage");
  try {
    const r = await automationControl<WaState>("connect");
    if (!r.qrBase64 && r.state !== "open") return { error: "No QR code came back. Wait a few seconds and try again." };
    return r;
  } catch (e) { return { error: failMessage(e) }; }
}

export async function whatsappDisconnect(): Promise<WaState> {
  await requirePermission("whatsapp.manage");
  try { return await automationControl<WaState>("disconnect"); } catch (e) { return { error: failMessage(e) }; }
}

export async function whatsappTest(_: ActionState, fd: FormData): Promise<ActionState> {
  await requirePermission("whatsapp.manage");
  try {
    const number = (str(fd, "number", { required: true, max: 30 }) ?? "").replace(/\D/g, "").replace(/^00/, "");
    if (!/^[0-9]{8,15}$/.test(number)) throw new FormError("Enter the number with country code, for example 9665XXXXXXXX.");
    const r = await automationControl<{ ok: boolean; error?: string }>("test", { number, text: "Test message from the Travels CRM. WhatsApp is working!" });
    return r.ok ? { ok: "Test message sent." } : { error: r.error ?? "WhatsApp did not accept the message. Is it connected?" };
  } catch (e) { return { error: failMessage(e) }; }
}

const LIST_MAX = 10;

function cleanList(v: string | null, kind: "phone" | "email") {
  const items = (v ?? "").split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
  if (items.length > LIST_MAX) throw new FormError(`Add at most ${LIST_MAX} ${kind === "phone" ? "numbers" : "emails"}.`);
  for (const it of items) {
    if (kind === "phone" && !/^\+?[0-9 ]{8,20}$/.test(it)) throw new FormError(`"${it}" is not a valid phone number.`);
    if (kind === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(it)) throw new FormError(`"${it}" is not a valid email.`);
  }
  return items.join(", ");
}

export async function saveAlertSettings(_: ActionState, fd: FormData): Promise<ActionState> {
  await requirePermission("whatsapp.manage");
  try {
    const time = (k: string) => {
      const v = str(fd, k, { max: 5 }) ?? "";
      if (v && !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw new FormError("Quiet hours must look like 21:00.");
      return v;
    };
    const fromEmail = str(fd, "email_from", { max: 120 }) ?? "";
    if (fromEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fromEmail)) throw new FormError("Sender email is not valid.");
    const emergency = str(fd, "emergency_phone", { max: 30 }) ?? "";
    if (emergency && !/^\+?[0-9 ]{6,20}$/.test(emergency)) throw new FormError("Emergency number is not valid.");
    const cc = (str(fd, "default_country_code", { max: 4 }) ?? "966").replace(/\D/g, "");
    if (!/^\d{1,4}$/.test(cc)) throw new FormError("Country code must be digits, like 966.");
    const h = await headers();
    const settings = {
      company_name: str(fd, "company_name", { max: 80 }) ?? "",
      staff_whatsapp: cleanList(str(fd, "staff_whatsapp", { max: 400 }), "phone"),
      alert_email: cleanList(str(fd, "alert_email", { max: 600 }), "email"),
      email_from: fromEmail,
      emergency_phone: emergency,
      default_country_code: cc,
      quiet_start: time("quiet_start"),
      quiet_end: time("quiet_end"),
      email_alerts_enabled: fd.get("email_alerts_enabled") === "on" ? "true" : "false",
      traveller_email_enabled: fd.get("traveller_email_enabled") === "on" ? "true" : "false",
      // Where n8n reaches this CRM for the nightly sync.
      crm_url: `${h.get("x-forwarded-proto") ?? "https"}://${h.get("x-forwarded-host") ?? h.get("host")}`,
    };
    const r = await automationControl<{ ok: boolean; error?: string }>("save_settings", { settings });
    if (!r.ok) return { error: r.error ?? "Not saved." };
    revalidatePath("/settings/whatsapp");
    return { ok: "Saved." };
  } catch (e) { return { error: failMessage(e) }; }
}

export async function saveMessageTemplate(_: ActionState, fd: FormData): Promise<ActionState> {
  await requirePermission("templates.manage");
  try {
    const key = str(fd, "key", { required: true, max: 60 })!;
    if (!/^[a-z0-9_]+$/.test(key)) throw new FormError("Unknown template.");
    const body = str(fd, "body", { required: true, max: 1500 })!;
    const r = await automationControl<{ ok: boolean; error?: string }>("save_template", { key, body, enabled: fd.get("enabled") === "on" });
    if (!r.ok) return { error: r.error ?? "Not saved." };
    revalidatePath("/settings/templates");
    return { ok: "Saved." };
  } catch (e) { return { error: failMessage(e) }; }
}
