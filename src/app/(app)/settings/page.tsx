import { requireAdmin } from "@/lib/dal";
import { query } from "@/lib/db";
import { label } from "@/lib/format";
import { ActionForm, Submit } from "@/components/action-form";
import { Field } from "@/components/field";
import { Badge, Card, PageHeader } from "@/components/ui";
import { addUser, saveTemplate, toggleUser } from "./actions";

export default async function SettingsPage() {
  const me = await requireAdmin();
  const [users, templates] = await Promise.all([
    query<{ id: string; name: string; email: string; role: string; active: boolean }>("SELECT id, name, email, role, active FROM auth.users ORDER BY active DESC, name"),
    query<{ event: string; enabled: boolean; template: string }>("SELECT event, enabled, template FROM notify.settings ORDER BY event"),
  ]);
  return (
    <>
      <PageHeader title="Settings" subtitle="Staff accounts and automatic message templates" />
      <div className="grid gap-4 xl:grid-cols-2">
        <div className="space-y-4">
          <Card title="Staff accounts">
            <table className="w-full"><tbody>{users.map((u) => (
              <tr key={u.id} className={u.active ? "" : "text-neutral-400"}>
                <td className="td font-medium">{u.name}<div className="text-xs text-neutral-500">{u.email}</div></td>
                <td className="td"><Badge value={u.role} /></td>
                <td className="td text-right">{Number(u.id) !== me.id && (
                  <form action={toggleUser}><input type="hidden" name="id" value={u.id} /><button className="rounded border border-neutral-300 px-2 py-1 text-xs hover:bg-neutral-100">{u.active ? "Disable" : "Enable"}</button></form>)}</td>
              </tr>))}</tbody></table>
          </Card>
          <Card title="Add staff member">
            <ActionForm action={addUser} resetOnSuccess className="grid grid-cols-2 gap-3">
              <Field label="Name" name="name" required />
              <Field label="Email" name="email" type="email" required />
              <Field label="Password (min 8)" name="password" type="password" required />
              <Field label="Role" name="role" required defaultValue="staff" options={[{ value: "staff", label: "Staff" }, { value: "admin", label: "Admin" }]} />
              <div className="col-span-2"><Submit>Add user</Submit></div>
            </ActionForm>
          </Card>
        </div>
        <Card title="Message templates">
          <p className="mb-4 text-xs text-neutral-500">Placeholders: {"{name} {destination} {amount} {date} {booking}"}. Messages go to the webhook set in NOTIFY_WEBHOOK_URL (for example n8n → WhatsApp and email).</p>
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
      </div>
    </>
  );
}
