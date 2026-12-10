import Link from "next/link";
import { requirePermission } from "@/lib/dal";
import { query } from "@/lib/db";
import { label, money } from "@/lib/format";
import { monthRange } from "@/lib/range";
import { Card, Empty, Stat } from "@/components/ui";
import { RangeForm } from "@/components/range-form";

export default async function RevenuePage({ searchParams }: PageProps<"/accounts/revenue">) {
  await requirePermission("accounts.view");
  const { from, to } = monthRange(await searchParams);
  // One pass over the payments in the range; grouping sets give totals by month, by method and overall.
  const [rows, top] = await Promise.all([query<{ month: string | null; method: string | null; total: string; n: number }>(
    `SELECT to_char(paid_at, 'YYYY-MM') AS month, method, sum(amount) AS total, count(*)::int AS n
       FROM finance.money WHERE paid_at::date BETWEEN $1 AND $2
      GROUP BY GROUPING SETS ((to_char(paid_at, 'YYYY-MM')), (method), ())`, [from, to]),
    query<{ customer_id: string; name: string; total: string; n: number }>(
    `SELECT c.id AS customer_id, c.name, sum(p.amount) AS total, count(*)::int AS n
       FROM finance.money p JOIN ops.bookings b ON b.id = p.booking_id JOIN crm.customers c ON c.id = b.customer_id
      WHERE p.paid_at::date BETWEEN $1 AND $2 GROUP BY c.id, c.name ORDER BY sum(p.amount) DESC LIMIT 10`, [from, to]),
  ]);
  const all = rows.find((r) => r.month === null && r.method === null);
  const byMonth = rows.filter((r) => r.month !== null).sort((a, b) => a.month!.localeCompare(b.month!));
  const byMethod = rows.filter((r) => r.method !== null).sort((a, b) => Number(b.total) - Number(a.total));
  const total = Number(all?.total ?? 0);
  return (
    <>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <RangeForm from={from} to={to} />
        <Link href={`/payments?from=${from}&to=${to}`} className="btn-outline">See every payment →</Link>
      </div>
      <div className="mb-4 grid grid-cols-3 gap-4">
        <Stat label="Money received" value={money(total)} note="Payments minus refunds" />
        <Stat label="Payments and refunds" value={all?.n ?? 0} />
        <Stat label="Average payment" value={money(all?.n ? total / all.n : 0)} />
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="By month">
          {byMonth.length === 0 ? <Empty>No payments in this period.</Empty> : (
            <table className="w-full"><tbody>{byMonth.map((m) => (
              <tr key={m.month}><td className="td">{new Date(`${m.month}-01T00:00:00`).toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</td><td className="td text-neutral-500">{m.n}</td><td className="td text-right font-semibold">{money(m.total)}</td></tr>))}
            </tbody></table>)}
        </Card>
        <Card title="By payment method">
          {byMethod.length === 0 ? <Empty>No payments in this period.</Empty> : byMethod.map((m) => {
            const pct = total ? Math.round((Number(m.total) / total) * 100) : 0;
            return (
              <div key={m.method} className="mb-3">
                <div className="mb-1 flex justify-between text-sm"><span>{label(m.method)}</span><span className="font-semibold">{money(m.total)} · {pct}%</span></div>
                <div className="h-2 rounded-full bg-neutral-100"><div className="h-2 rounded-full bg-neutral-950" style={{ width: `${pct}%` }} /></div>
              </div>);
          })}
        </Card>
        <Card title="Top customers">
          {top.length === 0 ? <Empty>No payments in this period.</Empty> : (
            <table className="w-full"><tbody>{top.map((c) => (
              <tr key={c.customer_id} className="row-link hover:bg-neutral-50"><td className="td"><Link href={`/customers/${c.customer_id}`} className="row-main hover:underline">{c.name}</Link></td><td className="td text-neutral-500">{c.n}</td><td className="td text-right font-semibold">{money(c.total)}</td></tr>))}
            </tbody></table>)}
        </Card>
      </div>
    </>
  );
}
