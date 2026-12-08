import { requirePermission } from "@/lib/dal";
import { query } from "@/lib/db";
import { label } from "@/lib/format";
import { ActionForm, Submit } from "@/components/action-form";
import { Card, PageHeader } from "@/components/ui";
import { saveTemplate } from "../actions";

export default async function TemplatesPage() {
  await requirePermission("templates.manage");
  const templates = await query<{ event: string; enabled: boolean; template: string }>("SELECT event, enabled, template FROM notify.settings ORDER BY event");
  return (
    <>
      <PageHeader title="Message templates" subtitle="Automatic WhatsApp and email messages. Connect the sending service in Integrations." />
      <Card className="max-w-3xl">
        <p className="mb-4 text-xs text-neutral-500">Placeholders: {"{name} {destination} {amount} {date} {booking}"}</p>
        <div className="space-y-4">{templates.map((t) => (
          <ActionForm key={t.event} action={saveTemplate} className="space-y-2 border-b border-neutral-100 pb-4 last:border-0">
            <input type="hidden" name="event" value={t.event} />
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold">{label(t.event)}</p>
              <label className="flex items-center gap-2 text-xs"><input type="checkbox" name="enabled" defaultChecked={t.enabled} className="accent-neutral-950" /> Enabled</label>
            </div>
            <textarea name="template" defaultValue={t.template} rows={2} maxLength={1000} className="input" aria-label={`${t.event} template`} />
            <Submit variant="outline">Save</Submit>
          </ActionForm>))}</div>
      </Card>
    </>
  );
}
