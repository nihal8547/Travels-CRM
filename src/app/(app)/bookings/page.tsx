import Link from "next/link";
import { requirePermission } from "@/lib/dal";
import { query } from "@/lib/db";
import { date, money } from "@/lib/format";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { PAGE_SIZE, Pager, first, pageFrom } from "@/components/pager";

const TABS = [["upcoming", "Upcoming"], ["balance", "Balance due"], ["past", "Past"], ["all", "All"]] as const;

export default async function BookingsPage({ searchParams }: PageProps<"/bookings">) {
  await requirePermission("bookings.view");
  const sp = await searchParams;
  const view = TABS.find(([v]) => v === first(sp.view))?.[0] ?? "upcoming";
  const page = pageFrom(sp.page);
  const rows = await query<{ id: string; name: string; destination: string; start_date: string; end_date: string | null; pax: number; total_amount: string; paid: string; status: string }>(
    `SELECT b.id, c.name, b.destination, b.start_date::text, b.end_date::text, b.pax, b.total_amount, coalesce(p.paid,0) AS paid, b.status
       FROM ops.bookings b JOIN crm.customers c ON c.id = b.customer_id
       LEFT JOIN (SELECT booking_id, sum(amount) AS paid FROM finance.payments GROUP BY booking_id) p ON p.booking_id = b.id
      WHERE CASE $1
              WHEN 'upcoming' THEN b.start_date >= current_date AND b.status = 'confirmed'
              WHEN 'balance'  THEN b.status <> 'cancelled' AND b.total_amount > coalesce(p.paid,0)
              WHEN 'past'     THEN b.start_date < current_date
              ELSE true END
      ORDER BY CASE WHEN $1 = 'past' THEN NULL ELSE b.start_date END, b.start_date DESC
      LIMIT $2 OFFSET $3`,
    [view, PAGE_SIZE + 1, (page - 1) * PAGE_SIZE],
  );
  const list = rows.slice(0, PAGE_SIZE);
  return (
    <>
      <PageHeader title="Bookings" subtitle="Bookings are created when an enquiry is marked as paid" />
      <div className="mb-4 flex gap-2">
        {TABS.map(([v, l]) => (
          <Link key={v} href={`?view=${v}`} className={`rounded-full border px-3 py-1.5 text-sm ${view === v ? "border-neutral-950 bg-neutral-950 text-white" : "border-neutral-300 bg-white"}`}>{l}</Link>
        ))}
      </div>
      <Card>
        {list.length === 0 ? <Empty>No bookings here.</Empty> : (
          <table className="w-full">
            <thead><tr><th className="th">#</th><th className="th">Customer</th><th className="th">Destination</th><th className="th">Dates</th><th className="th">Pax</th><th className="th">Total</th><th className="th">Balance</th><th className="th">Status</th></tr></thead>
            <tbody>{list.map((b) => {
              const bal = Number(b.total_amount) - Number(b.paid);
              return (
                <tr key={b.id} className="hover:bg-neutral-50">
                  <td className="td"><Link href={`/bookings/${b.id}`} className="font-semibold hover:underline">#{b.id}</Link></td>
                  <td className="td">{b.name}</td><td className="td">{b.destination}</td>
                  <td className="td">{date(b.start_date)}{b.end_date ? ` – ${date(b.end_date)}` : ""}</td>
                  <td className="td">{b.pax}</td><td className="td">{money(b.total_amount)}</td>
                  <td className={`td ${bal > 0 ? "font-semibold" : "text-neutral-400"}`}>{bal > 0 ? money(bal) : "Paid"}</td>
                  <td className="td"><Badge value={b.status} /></td>
                </tr>);
            })}</tbody>
          </table>
        )}
      </Card>
      <Pager page={page} hasNext={rows.length > PAGE_SIZE} params={{ view }} />
    </>
  );
}
