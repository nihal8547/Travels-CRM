import Link from "next/link";
import { requirePermission } from "@/lib/dal";
import { automationConnected, automationControl } from "@/lib/automation";
import { ActionForm, Submit } from "@/components/action-form";
import { Field } from "@/components/field";
import { Card, PageHeader } from "@/components/ui";
import { WhatsAppConnection } from "./connection";
import { saveAlertSettings, whatsappTest, type WaState } from "./actions";

type Config = { settings: Record<string, string> };

export default async function WhatsAppPage() {
  await requirePermission("whatsapp.manage");
  if (!(await automationConnected())) {
    return (
      <>
        <PageHeader sub title="WhatsApp & Alerts" />
        <Card className="max-w-2xl">
          <p className="text-sm">The WhatsApp automation is not connected yet. Add the n8n URL and secret in{" "}
            <Link href="/settings/integrations#channel" className="underline">Integrations</Link> first.</p>
        </Card>
      </>
    );
  }
  // Both calls go to n8n at the same time.
  const [status, config] = await Promise.all([
    automationControl<WaState>("status").catch((e: Error) => ({ error: e.message }) as WaState),
    automationControl<Config>("config").catch(() => null),
  ]);
  const s = config?.settings ?? {};
  return (
    <>
      <PageHeader sub title="WhatsApp & Alerts" subtitle="Connect the business WhatsApp number and choose who gets alerts" />
      <div className="grid gap-4 xl:grid-cols-2">
        <div className="space-y-4">
          <Card title="WhatsApp connection">
            <WhatsAppConnection initial={status} />
          </Card>
          <Card title="Send a test message">
            <ActionForm action={whatsappTest} className="grid grid-cols-3 gap-3">
              <Field label="WhatsApp number with country code" name="number" required placeholder="974XXXXXXXX" className="col-span-2" />
              <div className="flex items-end"><Submit variant="outline">Send test</Submit></div>
            </ActionForm>
          </Card>
        </div>
        <Card title="Alerts and message settings">
          {!config ? <p className="text-sm">Could not load the settings from the automation server. Try again in a minute.</p> : (
            <ActionForm action={saveAlertSettings} className="grid grid-cols-2 gap-3">
              <Field label="Company name (used in messages)" name="company_name" defaultValue={s.company_name} className="col-span-2" />
              <Field label="Staff WhatsApp numbers (comma separated)" name="staff_whatsapp" defaultValue={s.staff_whatsapp} placeholder="974XXXXXXXX, 974YYYYYYYY" className="col-span-2" />
              <Field label="Alert emails (comma separated)" name="alert_email" defaultValue={s.alert_email} placeholder="owner@yourcompany.com" className="col-span-2" />
              <Field label="Send emails from" name="email_from" type="email" defaultValue={s.email_from} placeholder="The mailbox set in n8n (Travels SMTP)" />
              <Field label="Emergency contact number" name="emergency_phone" defaultValue={s.emergency_phone} placeholder="+974 XXXX XXXX" />
              <Field label="Quiet hours start" name="quiet_start" type="time" defaultValue={s.quiet_start} />
              <Field label="Quiet hours end" name="quiet_end" type="time" defaultValue={s.quiet_end} />
              <Field label="Default country code" name="default_country_code" defaultValue={s.default_country_code} />
              <div className="col-span-2 space-y-2 text-sm">
                <label className="flex items-center gap-2"><input type="checkbox" name="email_alerts_enabled" defaultChecked={s.email_alerts_enabled === "true"} className="accent-neutral-950" /> Also send staff alerts and the daily report by email</label>
                <label className="flex items-center gap-2"><input type="checkbox" name="traveller_email_enabled" defaultChecked={s.traveller_email_enabled === "true"} className="accent-neutral-950" /> Also email travellers (when they have an email)</label>
              </div>
              <p className="col-span-2 text-xs text-neutral-500">
                Staff get new enquiry alerts, the 8 AM daily report and failed message alerts. During quiet hours travellers get no messages,
                except travel-day and pickup reminders. Edit the message texts in <Link href="/settings/templates" className="underline">Message Templates</Link>.
              </p>
              <div className="col-span-2"><Submit>Save</Submit></div>
            </ActionForm>
          )}
        </Card>
      </div>
    </>
  );
}
