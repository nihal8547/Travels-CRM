"use server";
import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/dal";
import { query, queryOne } from "@/lib/db";
import { newApiKey } from "@/lib/api";
import { EVENTS, sendToHook } from "@/lib/events";
import { getConfig, setConfig } from "@/lib/config";
import { deliver } from "@/lib/notify";
import { str, oneOf, id, errorMessage, FormError, type ActionState } from "@/lib/forms";

const PATH = "/settings/integrations";

function checkUrl(v: string | null, label: string) {
  if (!v) return null;
  let u: URL;
  try { u = new URL(v); } catch { throw new FormError(`${label} is not a valid URL`); }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new FormError(`${label} must start with https://`);
  if (u.username || u.password) throw new FormError(`${label} must not contain a username or password`);
  return u.toString();
}

// ---- API keys ----
export async function createApiKey(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requirePermission("integrations.manage");
  try {
    const name = str(fd, "name", { required: true, max: 80 })!;
    const scope = oneOf(fd, "scope", ["read", "write", "form"] as const);
    const k = newApiKey();
    await query("INSERT INTO auth.api_keys (name, key_prefix, key_hash, scope, created_by) VALUES ($1,$2,$3,$4,$5)",
      [name, k.prefix, k.hash, scope, admin.id]);
    revalidatePath(PATH);
    return { ok: `Key "${name}" created.`, secret: k.key };
  } catch (e) { return { error: errorMessage(e) }; }
}

export async function revokeApiKey(fd: FormData) {
  await requirePermission("integrations.manage");
  await query("UPDATE auth.api_keys SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL", [id(fd.get("id"))]);
  revalidatePath(PATH);
}

// ---- Outgoing webhooks ----
export async function createWebhook(_: ActionState, fd: FormData): Promise<ActionState> {
  await requirePermission("integrations.manage");
  try {
    const name = str(fd, "name", { required: true, max: 80 })!;
    const url = checkUrl(str(fd, "url", { required: true, max: 500 }), "URL")!;
    const events = fd.getAll("events").map(String).filter((e) => (EVENTS as readonly string[]).includes(e));
    if (events.length === 0) return { error: "Pick at least one event." };
    const secret = "whsec_" + randomBytes(24).toString("base64url");
    await query("INSERT INTO notify.webhooks (name, url, secret, events) VALUES ($1,$2,$3,$4)", [name, url, secret, events]);
    revalidatePath(PATH);
    return { ok: `Webhook "${name}" added. Use this signing secret to check that requests really come from TravelDesk:`, secret };
  } catch (e) { return { error: errorMessage(e) }; }
}

export async function toggleWebhook(fd: FormData) {
  await requirePermission("integrations.manage");
  await query("UPDATE notify.webhooks SET active = NOT active WHERE id = $1", [id(fd.get("id"))]);
  revalidatePath(PATH);
}

export async function deleteWebhook(fd: FormData) {
  await requirePermission("integrations.manage");
  await query("DELETE FROM notify.webhooks WHERE id = $1", [id(fd.get("id"))]);
  revalidatePath(PATH);
}

export async function testWebhook(fd: FormData) {
  await requirePermission("integrations.manage");
  const hook = await queryOne<{ id: string; url: string; secret: string }>("SELECT id, url, secret FROM notify.webhooks WHERE id = $1", [id(fd.get("id"))]);
  if (hook) await sendToHook(hook, "ping", { message: "Test from TravelDesk" });
  revalidatePath(PATH);
}

// ---- WhatsApp / email notification channel ----
export async function saveChannel(_: ActionState, fd: FormData): Promise<ActionState> {
  await requirePermission("integrations.manage");
  try {
    await setConfig("notify_webhook_url", checkUrl(str(fd, "notify_webhook_url", { max: 500 }), "Webhook URL"));
    const token = str(fd, "notify_webhook_token", { max: 300 });
    if (token !== "********") await setConfig("notify_webhook_token", token);
    revalidatePath(PATH);
    return { ok: "Saved." };
  } catch (e) { return { error: errorMessage(e) }; }
}

export async function sendTestMessage(_: ActionState, fd: FormData): Promise<ActionState> {
  await requirePermission("integrations.manage");
  try {
    const to = str(fd, "to", { required: true, max: 120 })!;
    const channel = to.includes("@") ? "email" : "whatsapp";
    const cfg = await getConfig(["notify_webhook_url", "notify_webhook_token"]);
    const status = await deliver(channel, to, "Test message from TravelDesk. Your connection works!", "test",
      { type: "test", id: 0 }, { url: cfg.notify_webhook_url, token: cfg.notify_webhook_token });
    revalidatePath("/notifications");
    if (status === "sent") return { ok: `Test ${channel === "email" ? "email" : "WhatsApp"} message sent.` };
    if (status === "skipped") return { error: "No webhook URL is set yet." };
    return { error: "The webhook did not accept the message. See Notifications for the error." };
  } catch (e) { return { error: errorMessage(e) }; }
}
