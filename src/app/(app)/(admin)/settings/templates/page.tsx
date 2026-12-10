import Link from "next/link";
import { requirePermission } from "@/lib/dal";
import { automationConnected, automationControl } from "@/lib/automation";
import { ActionForm, Submit } from "@/components/action-form";
import { Badge, Card, PageHeader } from "@/components/ui";
import { saveMessageTemplate } from "../whatsapp/actions";

type Template = { key: string; audience: string; enabled: boolean; title: string; body: string; when: string };

export default async function TemplatesPage() {
  await requirePermission("templates.manage");
  const config = (await automationConnected())
    ? await automationControl<{ templates: Template[] }>("config").catch(() => null)
    : null;
  return (
    <>
      <PageHeader sub title="Message templates" subtitle="Automatic WhatsApp (and email) messages sent by n8n" />
      <Card className="max-w-3xl">
        {!config ? (
          <p className="text-sm">Templates are stored in the WhatsApp automation. Connect it in <Link href="/settings/integrations#channel" className="underline">Integrations</Link>, then come back.</p>
        ) : (
          <>
            <p className="mb-4 text-xs text-neutral-500">
              Placeholders: {"{name} {destination} {date} {end_date} {booking} {total} {paid} {balance} {pickup_time} {pickup_line} {emergency} {company} {passport_expiry}"}.
              Staff messages also use {"{phone} {notes_line} {digest}"}.
            </p>
            <div className="space-y-4">{config.templates.map((t) => (
              <ActionForm key={t.key} action={saveMessageTemplate} className="space-y-2 border-b border-neutral-100 pb-4 last:border-0">
                <input type="hidden" name="key" value={t.key} />
                <div className="flex items-center gap-2">
                  <p className="flex-1 text-sm font-semibold">{t.title} <span className="font-normal text-neutral-500">· {t.when}</span></p>
                  <Badge value={t.audience} />
                  <label className="flex items-center gap-2 text-xs"><input type="checkbox" name="enabled" defaultChecked={t.enabled} className="accent-neutral-950" /> On</label>
                </div>
                <textarea name="body" defaultValue={t.body} rows={Math.min(8, t.body.split("\n").length + 1)} maxLength={1500} className="input" aria-label={`${t.title} message`} />
                <Submit variant="outline">Save</Submit>
              </ActionForm>))}</div>
          </>
        )}
      </Card>
    </>
  );
}
