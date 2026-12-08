import Link from "next/link";
import { requirePermission, can } from "@/lib/dal";
import { query, queryOne } from "@/lib/db";
import { date, label, money } from "@/lib/format";
import { monthRange } from "@/lib/range";
import { Card, Empty, Stat } from "@/components/ui";
import { RangeForm } from "@/components/range-form";

type Sum = { money_in: string; vendor_paid: string; office_paid: string; sales: string; cost_of_sales: string; office_spent: string; receivable: string; payable_vendor: string; payable_office: string };

export default async function AccountsSummary({ searchParams }: PageProps<"/accounts">) {
  const user = await requirePermission("accounts.view");
  const { from, to } = monthRange(await searchParams);
  const [s, months, byCat] = await Promise.all([
    queryOne<Sum>(
      `SELECT
         (SELECT coalesce(sum(amount),0) FROM finance.payments WHERE paid_at::date BETWEEN $1 AND $2) AS money_in,
         (SELECT coalesce(sum(amount),0) FROM finance.expenses WHERE paid AND paid_on BETWEEN $1 AND $2) AS vendor_paid,
         (SELECT coalesce(sum(amount),0) FROM finance.office_expenses WHERE paid AND paid_on BETWEEN $1 AND $2) AS office_paid,
         (SELECT coalesce(sum(total_amount),0) FROM ops.bookings WHERE status <> 'cancelled' AND start_date BETWEEN $1 AND $2) AS sales,
         (SELECT coalesce(sum(e.amount),0) FROM finance.expenses e JOIN ops.bookings b ON b.id = e.booking_id
           WHERE b.status <> 'cancelled' AND b.start_date BETWEEN $1 AND $2) AS cost_of_sales,
         (SELECT coalesce(sum(amount),0) FROM finance.office_expenses WHERE spent_on BETWEEN $1 AND $2) AS office_spent,
         (SELECT coalesce(sum(greatest(b.total_amount - coalesce(p.paid,0), 0)),0) FROM ops.bookings b
            LEFT JOIN (SELECT booking_id, sum(amount) AS paid FROM finance.payments GROUP BY booking_id) p ON p.booking_id = b.id
           WHERE b.status <> 'cancelled') AS receivable,
         (SELECT coalesce(sum(amount),0) FROM finance.expenses WHERE NOT paid) AS payable_vendor,
         (SELECT coalesce(sum(amount),0) FROM finance.office_expenses WHERE NOT paid) AS payable_office`, [from, to]),
    // Month by month inside the range.
    query<{ month: string; money_in: string; money_out: string; sales: string; costs: string; office: string }>(
      `WITH m AS (SELECT generate_series(date_trunc('month', $1::date), date_trunc('month', $2::date), interval '1 month')::date AS month)
       SELECT to_char(m.month, 'YYYY-MM') AS month,
              (SELECT coalesce(sum(amount),0) FROM finance.payments WHERE paid_at::date BETWEEN greatest(m.month, $1::date) AND least((m.month + interval '1 month - 1 day')::date, $2::date)) AS money_in,
              (SELECT coalesce(sum(amount),0) FROM finance.expenses WHERE paid AND paid_on BETWEEN greatest(m.month, $1::date) AND least((m.month + interval '1 month - 1 day')::date, $2::date))
            + (SELECT coalesce(sum(amount),0) FROM finance.office_expenses WHERE paid AND paid_on BETWEEN greatest(m.month, $1::date) AND least((m.month + interval '1 month - 1 day')::date, $2::date)) AS money_out,
              (SELECT coalesce(sum(total_amount),0) FROM ops.bookings WHERE status <> 'cancelled' AND start_date BETWEEN greatest(m.month, $1::date) AND least((m.month + interval '1 month - 1 day')::date, $2::date)) AS sales,
              (SELECT coalesce(sum(e.amount),0) FROM finance.expenses e JOIN ops.bookings b ON b.id = e.booking_id
                WHERE b.status <> 'cancelled' AND b.start_date BETWEEN greatest(m.month, $1::date) AND least((m.month + interval '1 month - 1 day')::date, $2::date)) AS costs,
              (SELECT coalesce(sum(amount),0) FROM finance.office_expenses WHERE spent_on BETWEEN greatest(m.month, $1::date) AND least((m.month + interval '1 month - 1 day')::date, $2::date)) AS office
         FROM m ORDER BY m.month LIMIT 36`, [from, to]),
    query<{ category: string; total: string; n: number }>(
      `SELECT category, sum(amount) AS total, count(*)::int AS n FROM finance.office_expenses
        WHERE spent_on BETWEEN $1 AND $2 GROUP BY category ORDER BY sum(amount) DESC`, [from, to]),
  ]);
  const n = (v: string | undefined) => Number(v ?? 0);
  const gross = n(s?.sales) - n(s?.cost_of_sales);
  const net = gross - n(s?.office_spent);
  const cash = n(s?.money_in) - n(s?.vendor_paid) - n(s?.office_paid);
  const payable = n(s?.payable_vendor) + n(s?.payable_office);
  const qs = `from=${from}&to=${to}`;
  const line = (k: string, v: number, strong = false, minus = false) => (
    <tr><td className={`td ${strong ? "font-bold" : ""}`}>{k}</td><td className={`td text-right ${strong ? "font-bold" : ""}`}>{minus && v ? `− ${money(v)}` : money(v)}</td></tr>);

  return (
    <>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <RangeForm from={from} to={to} />
        {can(user, "data.export") && (
          <a href={`/files/export?${qs}&sheets=payments&sheets=office_expenses&sheets=expenses&sheets=receivables`} className="btn-outline">⇩ Export to Excel</a>)}
      </div>
      <div className="mb-4 grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat label="Revenue (money received)" value={money(s?.money_in)} note={`${date(from)} – ${date(to)}`} />
        <Stat label="Expenses paid" value={money(n(s?.vendor_paid) + n(s?.office_paid))} note={`Vendors ${money(s?.vendor_paid)} · Office ${money(s?.office_paid)}`} />
        <Link href="/accounts/receivables" className="block"><Stat label="To receive from customers" value={money(s?.receivable)} note="All open bookings, today" /></Link>
        <Link href="/accounts/payables" className="block"><Stat label="To pay (unpaid bills)" value={money(payable)} note={`Vendors ${money(s?.payable_vendor)} · Office ${money(s?.payable_office)}`} /></Link>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Profit and loss" action={<span className="text-xs text-neutral-500">Trips starting in the period</span>}>
          <table className="w-full"><tbody>
            {line("Sales (bookings)", n(s?.sales))}
            {line("Vendor costs for these trips", n(s?.cost_of_sales), false, true)}
            {line("Gross profit", gross, true)}
            {line("Office expenses", n(s?.office_spent), false, true)}
            {line("Net profit", net, true)}
          </tbody></table>
          <p className="mt-2 text-xs text-neutral-500">Net margin {n(s?.sales) > 0 ? `${Math.round((net / n(s?.sales)) * 100)}%` : "-"}. Cancelled bookings are left out.</p>
        </Card>
        <Card title="Cash flow" action={<span className="text-xs text-neutral-500">Money that moved in the period</span>}>
          <table className="w-full"><tbody>
            {line("Received from customers", n(s?.money_in))}
            {line("Paid to vendors", n(s?.vendor_paid), false, true)}
            {line("Office expenses paid", n(s?.office_paid), false, true)}
            {line("Net cash", cash, true)}
          </tbody></table>
        </Card>
        <Card title="By month">
          {months.length === 0 ? <Empty>No data.</Empty> : (
            <table className="w-full">
              <thead><tr><th className="th">Month</th><th className="th text-right">Received</th><th className="th text-right">Paid out</th><th className="th text-right">Net cash</th><th className="th text-right">Net profit</th></tr></thead>
              <tbody>{months.map((m) => (
                <tr key={m.month}>
                  <td className="td font-medium">{new Date(`${m.month}-01T00:00:00`).toLocaleDateString("en-GB", { month: "short", year: "numeric" })}</td>
                  <td className="td text-right">{money(m.money_in)}</td><td className="td text-right">{money(m.money_out)}</td>
                  <td className="td text-right font-semibold">{money(n(m.money_in) - n(m.money_out))}</td>
                  <td className="td text-right font-semibold">{money(n(m.sales) - n(m.costs) - n(m.office))}</td>
                </tr>))}</tbody>
            </table>)}
        </Card>
        <Card title="Office expenses by category" action={<Link href={`/accounts/expenses?${qs}`} className="text-xs font-semibold hover:underline">Open →</Link>}>
          {byCat.length === 0 ? <Empty>No office expenses in this period.</Empty> : (
            <table className="w-full"><tbody>{byCat.map((c) => (
              <tr key={c.category}><td className="td">{label(c.category)}</td><td className="td text-neutral-500">{c.n} item{c.n === 1 ? "" : "s"}</td><td className="td text-right font-semibold">{money(c.total)}</td></tr>))}
            </tbody></table>)}
        </Card>
      </div>
    </>
  );
}
