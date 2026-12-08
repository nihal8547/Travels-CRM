import { requirePermission, can } from "@/lib/dal";
import { query } from "@/lib/db";
import { label } from "@/lib/format";
import { ActionForm, Submit } from "@/components/action-form";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { PAGE_SIZE, Pager, pageFrom } from "@/components/pager";
import { runRemindersNow } from "../settings/actions";

export default async function NotificationsPage({ searchParams }: PageProps<"/notifications">) {
  const user = await requirePermission("notifications.view");
  const page = pageFrom((await searchParams).page);
  const rows = await query<{ id: string; event: string; channel: string; recipient: string; message: string; status: string; error: string | null; created_at: string }>(
    `SELECT id, event, channel, recipient, message, status, error, to_char(created_at AT TIME ZONE $3, 'DD Mon YYYY HH24:MI') AS created_at
       FROM notify.log ORDER BY created_at DESC LIMIT $1 OFFSET $2`,
    [PAGE_SIZE + 1, (page - 1) * PAGE_SIZE, process.env.APP_TIMEZONE ?? "Asia/Riyadh"]);
  return (
    <>
      <PageHeader title="Notifications" subtitle="Every automatic WhatsApp and email message, and whether it was sent" action={
        can(user, "notifications.run") ? <ActionForm action={runRemindersNow}><Submit variant="outline">Run reminders now</Submit></ActionForm> : undefined} />
      <Card>
        {rows.length === 0 ? <Empty>No notifications yet.</Empty> : (
          <table className="w-full">
            <thead><tr><th className="th">Time</th><th className="th">Event</th><th className="th">Channel</th><th className="th">To</th><th className="th">Message</th><th className="th">Status</th></tr></thead>
            <tbody>{rows.slice(0, PAGE_SIZE).map((n) => (
              <tr key={n.id}><td className="td whitespace-nowrap">{n.created_at}</td><td className="td">{label(n.event)}</td>
                <td className="td">{n.channel === "whatsapp" ? "WhatsApp" : "Email"}</td><td className="td">{n.recipient}</td>
                <td className="td max-w-md text-xs text-neutral-600">{n.message}{n.error && <div className="mt-1 text-neutral-950">⚠ {n.error}</div>}</td>
                <td className="td"><Badge value={n.status} /></td></tr>))}</tbody>
          </table>)}
      </Card>
      <Pager page={page} hasNext={rows.length > PAGE_SIZE} params={{}} />
    </>
  );
}
