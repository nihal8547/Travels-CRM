import Link from "next/link";
import { requirePermission } from "@/lib/dal";
import { automationConnected, automationControl } from "@/lib/automation";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { Pager, pageFrom } from "@/components/pager";

type Row = { id: number; title: string; channel: string; status: string; attempts: number; error: string | null; to_addr: string; name: string; booking_id: number | null; at: string };

export default async function NotificationsPage({ searchParams }: PageProps<"/notifications">) {
  await requirePermission("notifications.view");
  const page = pageFrom((await searchParams).page);
  const data = (await automationConnected())
    ? await automationControl<{ rows: Row[] }>("history", { page }).catch(() => null)
    : null;
  const rows = data?.rows ?? [];
  return (
    <>
      <PageHeader sub title="Message log" subtitle="Every automatic WhatsApp and email message: planned, sent or failed" />
      <Card>
        {!data ? <Empty>The WhatsApp automation is not connected or not reachable. See <Link href="/settings/integrations#channel" className="underline">Integrations</Link>.</Empty>
          : rows.length === 0 ? <Empty>No messages yet.</Empty> : (
          <table className="w-full">
            <thead><tr><th className="th">Time</th><th className="th">Message</th><th className="th">To</th><th className="th">Channel</th><th className="th">Status</th></tr></thead>
            <tbody>{rows.map((n) => (
              <tr key={n.id} className={n.booking_id ? "row-link hover:bg-neutral-50" : ""}>
                <td className="td whitespace-nowrap">{n.at}</td>
                <td className="td">{n.title}{n.booking_id && <span className="text-xs text-neutral-500"> · <Link href={`/bookings/${n.booking_id}`} className="row-main underline">#{n.booking_id}</Link></span>}
                  {n.error && n.status !== "cancelled" && <div className="mt-1 text-xs text-neutral-600">⚠ {n.error}</div>}</td>
                <td className="td">{n.name}<div className="text-xs text-neutral-500">{n.to_addr}</div></td>
                <td className="td">{n.channel === "whatsapp" ? "WhatsApp" : "Email"}</td>
                <td className="td"><Badge value={n.status} /></td>
              </tr>))}</tbody>
          </table>)}
      </Card>
      <Pager page={page} hasNext={rows.length >= 50} params={{}} />
    </>
  );
}
