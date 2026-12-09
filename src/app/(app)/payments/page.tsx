import Link from "next/link";
import { requirePermission } from "@/lib/dal";
import { query, queryOne } from "@/lib/db";
import { date, money, label, todayISO } from "@/lib/format";
import { Card, Empty, PageHeader } from "@/components/ui";
import { PAGE_SIZE, Pager, first, pageFrom } from "@/components/pager";

const iso = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);

export default async function PaymentsPage({ searchParams }: PageProps<"/payments">) {
  await requirePermission("payments.view");
  const sp = await searchParams;
  const today = todayISO();
  const from = iso(first(sp.from)) ?? today.slice(0, 8) + "01";
  const to = iso(first(sp.to)) ?? today;
  const page = pageFrom(sp.page);
  const [sum, rows] = await Promise.all([
    queryOne<{ total: string; n: number }>(
      "SELECT coalesce(sum(amount),0) AS total, count(*)::int AS n FROM finance.money WHERE paid_at::date BETWEEN $1 AND $2", [from, to]),
    query<{ id: string; booking_id: string; name: string; destination: string; amount: string; method: string; reference: string | null; paid_at: string; staff: string | null; kind: string; voided_at: string | null }>(
      `SELECT p.id, p.booking_id, coalesce(b.traveller_name, c.name) AS name, b.destination, p.amount, p.method, p.reference, p.paid_at::text, u.name AS staff, p.kind, p.voided_at::text
         FROM finance.payments p JOIN ops.bookings b ON b.id = p.booking_id JOIN crm.customers c ON c.id = b.customer_id
         LEFT JOIN auth.users u ON u.id = p.received_by
        WHERE p.paid_at::date BETWEEN $1 AND $2 ORDER BY p.paid_at DESC LIMIT $3 OFFSET $4`,
      [from, to, PAGE_SIZE + 1, (page - 1) * PAGE_SIZE]),
  ]);
  return (
    <>
      <PageHeader title="Payments" subtitle={`${sum?.n ?? 0} payments and refunds · ${money(sum?.total)} received after refunds · voided entries are struck through`} action={
        <form className="flex items-end gap-2">
          <div><label className="lbl" htmlFor="from">From</label><input id="from" name="from" type="date" defaultValue={from} className="input" /></div>
          <div><label className="lbl" htmlFor="to">To</label><input id="to" name="to" type="date" defaultValue={to} className="input" /></div>
          <button className="btn-outline">Filter</button>
        </form>} />
      <Card>
        {rows.length === 0 ? <Empty>No payments in this period.</Empty> : (
          <table className="w-full">
            <thead><tr><th className="th">Date</th><th className="th">Customer</th><th className="th">Booking</th><th className="th">Method</th><th className="th">Reference</th><th className="th">Received by</th><th className="th text-right">Amount</th></tr></thead>
            <tbody>{rows.slice(0, PAGE_SIZE).map((p) => (
              <tr key={p.id} className={`hover:bg-neutral-50 ${p.voided_at ? "text-neutral-400 line-through" : ""}`}>
                <td className="td">{date(p.paid_at)}</td><td className="td font-medium">{p.name}</td>
                <td className="td"><Link href={`/bookings/${p.booking_id}`} className="hover:underline">#{p.booking_id} · {p.destination}</Link></td>
                <td className="td">{label(p.method)}</td><td className="td">{p.reference ?? "-"}</td><td className="td">{p.staff ?? "-"}</td>
                <td className="td text-right font-semibold">{p.kind === "refund" ? `Refund − ${money(p.amount)}` : money(p.amount)}</td>
              </tr>))}</tbody>
          </table>)}
      </Card>
      <Pager page={page} hasNext={rows.length > PAGE_SIZE} params={{ from, to }} />
    </>
  );
}
