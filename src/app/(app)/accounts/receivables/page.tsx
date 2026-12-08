import Link from "next/link";
import { requirePermission, can } from "@/lib/dal";
import { query } from "@/lib/db";
import { date, money } from "@/lib/format";
import { Card, Empty, Stat } from "@/components/ui";
import { first } from "@/components/pager";

// Age of a balance = days since the trip started. Trips that haven't started are "not due yet".
const BUCKETS = [["upcoming", "Trip not started"], ["0_30", "0–30 days"], ["31_60", "31–60 days"], ["61_90", "61–90 days"], ["90_plus", "Over 90 days"]] as const;

export default async function ReceivablesPage({ searchParams }: PageProps<"/accounts/receivables">) {
  const user = await requirePermission("accounts.view");
  const age = first((await searchParams).age);
  const bucket = BUCKETS.find(([b]) => b === age)?.[0] ?? null;
  const rows = await query<{ id: string; customer_id: string; name: string; phone: string; destination: string; start_date: string; total_amount: string; paid: string; balance: string; days: number; age: string; last_paid: string | null }>(
    `SELECT * FROM (
       SELECT b.id, b.customer_id, c.name, c.phone, b.destination, b.start_date::text, b.total_amount, coalesce(p.paid,0) AS paid,
              b.total_amount - coalesce(p.paid,0) AS balance, (current_date - b.start_date) AS days, p.last_paid::text,
              CASE WHEN b.start_date > current_date THEN 'upcoming'
                   WHEN current_date - b.start_date <= 30 THEN '0_30'
                   WHEN current_date - b.start_date <= 60 THEN '31_60'
                   WHEN current_date - b.start_date <= 90 THEN '61_90' ELSE '90_plus' END AS age
         FROM ops.bookings b JOIN crm.customers c ON c.id = b.customer_id
         LEFT JOIN (SELECT booking_id, sum(amount) AS paid, max(paid_at)::date AS last_paid FROM finance.payments GROUP BY booking_id) p ON p.booking_id = b.id
        WHERE b.status <> 'cancelled' AND b.total_amount > coalesce(p.paid,0)) r
      ORDER BY r.start_date LIMIT 1000`);
  const sums = Object.fromEntries(BUCKETS.map(([b]) => [b, rows.filter((r) => r.age === b).reduce((s, r) => s + Number(r.balance), 0)]));
  const total = rows.reduce((s, r) => s + Number(r.balance), 0);
  const list = bucket ? rows.filter((r) => r.age === bucket) : rows;
  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-4 xl:grid-cols-6">
        <Link href="/accounts/receivables" className={`block ${bucket === null ? "[&>div]:!border-neutral-950" : ""}`}><Stat label="Total to receive" value={money(total)} note={`${rows.length} bookings`} /></Link>
        {BUCKETS.map(([b, t]) => (
          <Link key={b} href={`/accounts/receivables?age=${b}`} className={`block ${bucket === b ? "[&>div]:!border-neutral-950" : ""}`}><Stat label={t} value={money(sums[b])} /></Link>))}
      </div>
      <Card title={bucket ? BUCKETS.find(([b]) => b === bucket)![1] : "All open balances"} action={<span className="text-xs text-neutral-500">Record a payment on the booking page</span>}>
        {list.length === 0 ? <Empty>Nothing to receive. All bookings are fully paid.</Empty> : (
          <table className="w-full">
            <thead><tr><th className="th">Customer</th><th className="th">Booking</th><th className="th">Trip start</th><th className="th text-right">Total</th><th className="th text-right">Paid</th><th className="th text-right">Balance</th><th className="th">Last payment</th></tr></thead>
            <tbody>{list.map((r) => (
              <tr key={r.id} className="hover:bg-neutral-50">
                <td className="td">{can(user, "customers.view") ? <Link href={`/customers/${r.customer_id}`} className="font-semibold hover:underline">{r.name}</Link> : <b>{r.name}</b>}<div className="text-xs text-neutral-500">{r.phone}</div></td>
                <td className="td"><Link href={`/bookings/${r.id}`} className="hover:underline">#{r.id} · {r.destination}</Link></td>
                <td className="td">{date(r.start_date)}<div className="text-xs text-neutral-500">{r.days < 0 ? `in ${-r.days} days` : r.days === 0 ? "today" : `${r.days} days ago`}</div></td>
                <td className="td text-right">{money(r.total_amount)}</td><td className="td text-right">{money(r.paid)}</td>
                <td className="td text-right font-bold">{money(r.balance)}</td><td className="td">{date(r.last_paid)}</td>
              </tr>))}</tbody>
          </table>)}
      </Card>
    </>
  );
}
