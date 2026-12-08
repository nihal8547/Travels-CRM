import Link from "next/link";
import { can, type CurrentUser } from "@/lib/dal";
import { query } from "@/lib/db";
import { date } from "@/lib/format";
import { Badge, Card, Empty } from "@/components/ui";

export async function VisaList({ user, customerId, bookingId }: { user: CurrentUser; customerId: number; bookingId?: number }) {
  const visas = await query<{ id: string; traveller: string; country: string; status: string; valid_until: string | null }>(
    `SELECT id, traveller, country, status, valid_until::text FROM crm.visas
      WHERE customer_id = $1 AND ($2::bigint IS NULL OR booking_id = $2) ORDER BY updated_at DESC LIMIT 50`, [customerId, bookingId ?? null]);
  const add = `/visas/new?customer=${customerId}${bookingId ? `&booking=${bookingId}` : ""}`;
  return (
    <Card title="Visas" action={can(user, "visas.edit") ? <Link href={add} className="text-xs font-semibold hover:underline">+ Add visa</Link> : undefined}>
      {visas.length === 0 ? <Empty>No visa applications.</Empty> : visas.map((v) => (
        <Link key={v.id} href={`/visas/${v.id}`} className="flex items-center gap-3 border-b border-neutral-100 py-2.5 text-sm last:border-0 hover:bg-neutral-50">
          <span className="flex-1 font-medium">{v.traveller} · {v.country}</span>
          {v.valid_until && <span className="text-xs text-neutral-500">until {date(v.valid_until)}</span>}
          <Badge value={v.status} />
        </Link>))}
    </Card>
  );
}
