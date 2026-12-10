import Link from "next/link";
import { headers } from "next/headers";
import { requirePermission } from "@/lib/dal";
import { query } from "@/lib/db";
import { getConfig } from "@/lib/config";
import { EVENTS } from "@/lib/events";
import { label } from "@/lib/format";
import { ActionForm, Submit } from "@/components/action-form";
import { Field } from "@/components/field";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { createApiKey, createWebhook, deleteWebhook, revokeApiKey, saveChannel, testWebhook, toggleWebhook } from "./actions";

const small = "rounded border border-neutral-300 px-2 py-1 text-xs hover:bg-neutral-100";

export default async function IntegrationsPage() {
  await requirePermission("integrations.manage");
  const h = await headers();
  const base = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("x-forwarded-host") ?? h.get("host")}`;
  const tz = process.env.APP_TIMEZONE ?? "Asia/Qatar";
  const [keys, hooks, cfg] = await Promise.all([
    query<{ id: string; name: string; key_prefix: string; scope: string; last_used: string | null; created: string; revoked: boolean }>(
      `SELECT id, name, key_prefix, scope, to_char(last_used_at AT TIME ZONE $1, 'DD Mon YYYY HH24:MI') AS last_used,
              to_char(created_at AT TIME ZONE $1, 'DD Mon YYYY') AS created, revoked_at IS NOT NULL AS revoked
         FROM auth.api_keys ORDER BY revoked_at IS NOT NULL, created_at DESC LIMIT 200`, [tz]),
    query<{ id: string; name: string; url: string; events: string[]; active: boolean; last_status: string | null; last_error: string | null; last_at: string | null }>(
      `SELECT id, name, url, events, active, last_status, last_error, to_char(last_at AT TIME ZONE $1, 'DD Mon HH24:MI') AS last_at
         FROM notify.webhooks ORDER BY created_at DESC LIMIT 100`, [tz]),
    getConfig(["automation_url", "automation_secret"]),
  ]);
  const activeKeys = keys.filter((k) => !k.revoked);

  return (
    <>
      <PageHeader sub title="Integrations" subtitle="Connect other apps: REST API, webhooks, WhatsApp and email, and your website form" />

      <div className="mb-4 grid grid-cols-2 gap-4 xl:grid-cols-4">
        {[
          ["REST API", "Let other software read and add enquiries, customers, bookings and payments.", "#api"],
          ["Webhooks", "Tell n8n, Zapier, Make or your own system the moment something happens.", "#webhooks"],
          ["WhatsApp & Email", "Automatic WhatsApp and email messages through n8n and Evolution API.", "#channel"],
          ["Website form", "Enquiries from your website land straight in Enquiries.", "#website"],
        ].map(([t, d, href]) => (
          <a key={t} href={href} className="card block p-5 hover:border-neutral-950">
            <p className="font-semibold">{t}</p>
            <p className="mt-1 text-xs text-neutral-500">{d}</p>
          </a>
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="API keys" className="scroll-mt-6" >
          <div id="api" />
          <p className="mb-3 text-xs text-neutral-500">
            Base URL <code className="rounded bg-neutral-100 px-1">{base}/api/v1</code>. Send the key as <code className="rounded bg-neutral-100 px-1">Authorization: Bearer &lt;key&gt;</code>.
            Read keys can only read. Write keys can also create enquiries, mark them paid and record payments. Form keys only work with the website form.
          </p>
          {keys.length === 0 ? <Empty>No API keys yet.</Empty> : (
            <table className="mb-4 w-full"><tbody>{keys.map((k) => (
              <tr key={k.id} className={k.revoked ? "text-neutral-400" : ""}>
                <td className="td"><p className="font-medium">{k.name}</p><p className="font-mono text-xs text-neutral-500">{k.key_prefix}…</p></td>
                <td className="td"><Badge value={k.revoked ? "rejected" : k.scope === "write" ? "admin" : "staff"} /> <span className="text-xs">{k.revoked ? "Revoked" : label(k.scope)}</span></td>
                <td className="td text-xs text-neutral-500">Created {k.created}<br />{k.last_used ? `Last used ${k.last_used}` : "Never used"}</td>
                <td className="td text-right">{!k.revoked && (
                  <form action={revokeApiKey}><input type="hidden" name="id" value={k.id} /><button className={small}>Revoke</button></form>)}</td>
              </tr>))}</tbody></table>)}
          <ActionForm action={createApiKey} resetOnSuccess className="grid grid-cols-3 gap-3 border-t border-neutral-100 pt-4">
            <Field label="Key name" name="name" id="key_name" required placeholder="e.g. n8n, accounting" />
            <Field label="Access" name="scope" required defaultValue="read" options={[
              { value: "read", label: "Read only" }, { value: "write", label: "Read and write" }, { value: "form", label: "Website form only" }]} />
            <div className="flex items-end"><Submit>Create key</Submit></div>
          </ActionForm>
        </Card>

        <Card title="WhatsApp & email automation (n8n)">
          <div id="channel" />
          <p className="mb-3 text-xs text-neutral-500">
            WhatsApp (Evolution API) and email messages are planned and sent by n8n, which keeps its own database.
            The CRM sends each enquiry, payment and booking change to <code className="rounded bg-neutral-100 px-1">{"<URL>/events"}</code> and
            the settings pages use <code className="rounded bg-neutral-100 px-1">{"<URL>/control"}</code>, with the secret in the
            <code className="mx-1 rounded bg-neutral-100 px-1">x-travels-secret</code> header. n8n reads <code className="rounded bg-neutral-100 px-1">{base}/api/automation/sync</code> every night.
          </p>
          <ActionForm action={saveChannel} className="grid grid-cols-2 gap-3">
            <Field label="n8n webhook URL" name="automation_url" defaultValue={cfg.automation_url} placeholder="https://your-n8n/webhook/travels" className="col-span-2" />
            <Field label="Secret (same as in n8n)" name="automation_secret" type="password" defaultValue={cfg.automation_secret ? "********" : ""} />
            <div className="flex items-end"><Submit>Save</Submit></div>
          </ActionForm>
          {cfg.automation_url && cfg.automation_secret && (
            <p className="mt-3 text-sm"><Link href="/settings/whatsapp" className="underline">Connect WhatsApp and set alerts →</Link></p>
          )}
        </Card>

        <Card title="Webhooks (send events to other apps)">
          <div id="webhooks" />
          <p className="mb-3 text-xs text-neutral-500">
            Each event is POSTed as JSON <code className="rounded bg-neutral-100 px-1">{"{ event, created_at, data }"}</code>. The header
            <code className="mx-1 rounded bg-neutral-100 px-1">X-TravelDesk-Signature</code> is an HMAC-SHA256 of the body with the webhook&apos;s secret.
          </p>
          {hooks.length === 0 ? <Empty>No webhooks yet.</Empty> : hooks.map((w) => (
            <div key={w.id} className={`mb-3 rounded-lg border border-neutral-200 p-3 text-sm ${w.active ? "" : "opacity-50"}`}>
              <div className="flex items-center gap-2">
                <p className="flex-1 font-semibold">{w.name}</p>
                {w.last_status && <Badge value={w.last_status === "ok" ? "sent" : "failed"} />}
                <form action={testWebhook}><input type="hidden" name="id" value={w.id} /><button className={small}>Send test</button></form>
                <form action={toggleWebhook}><input type="hidden" name="id" value={w.id} /><button className={small}>{w.active ? "Pause" : "Resume"}</button></form>
                <form action={deleteWebhook}><input type="hidden" name="id" value={w.id} /><button className={small}>Delete</button></form>
              </div>
              <p className="mt-1 break-all font-mono text-xs text-neutral-500">{w.url}</p>
              <p className="mt-1 text-xs">{w.events.join(", ")}</p>
              {w.last_at && <p className="mt-1 text-xs text-neutral-500">Last call {w.last_at}{w.last_error ? ` · ${w.last_error}` : ""}</p>}
            </div>))}
          <ActionForm action={createWebhook} resetOnSuccess className="grid grid-cols-2 gap-3 border-t border-neutral-100 pt-4">
            <Field label="Name" name="name" id="hook_name" required placeholder="e.g. n8n sales flow" />
            <Field label="URL" name="url" id="hook_url" required placeholder="https://…" />
            <fieldset className="col-span-2">
              <legend className="lbl">Events</legend>
              <div className="flex flex-wrap gap-3">{EVENTS.map((e) => (
                <label key={e} className="flex items-center gap-1.5 text-xs"><input type="checkbox" name="events" value={e} defaultChecked className="accent-neutral-950" /> {e}</label>))}
              </div>
            </fieldset>
            <div className="col-span-2"><Submit>Add webhook</Submit></div>
          </ActionForm>
        </Card>

        <Card title="Website enquiry form">
          <div id="website" />
          <p className="mb-3 text-xs text-neutral-500">
            Create a key with <b>Website form only</b> access{activeKeys.some((k) => k.scope === "form") ? "" : " (you don't have one yet)"}, then paste this into your website and replace YOUR_FORM_KEY.
            The key can only add enquiries, so it is safe in the page. Each visitor can send up to 10 enquiries an hour.
          </p>
          <pre className="overflow-x-auto rounded-lg bg-neutral-950 p-3 text-[11px] leading-relaxed text-neutral-100">{`<form method="POST" action="${base}/api/public/enquiries">
  <input type="hidden" name="key" value="YOUR_FORM_KEY">
  <input name="name" placeholder="Your name" required>
  <input name="phone" placeholder="Phone with country code" required>
  <input name="email" type="email" placeholder="Email">
  <input name="destination" placeholder="Where to?" required>
  <input name="travel_date" type="date">
  <input name="pax" type="number" min="1" value="1">
  <textarea name="notes" placeholder="Anything else?"></textarea>
  <input name="company" style="display:none" tabindex="-1" autocomplete="off">
  <button>Send enquiry</button>
</form>`}</pre>
          <p className="mt-3 text-xs text-neutral-500">
            Other apps: <b>n8n</b>, <b>Zapier</b> and <b>Make</b> can use the webhooks above as triggers, and the REST API with an HTTP request to create enquiries or record payments.
            The full API guide is in <code className="rounded bg-neutral-100 px-1">docs/API.md</code>.
          </p>
        </Card>
      </div>
    </>
  );
}
