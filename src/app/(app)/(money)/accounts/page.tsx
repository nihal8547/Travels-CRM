import Link from "next/link";
import { requirePermission, can } from "@/lib/dal";
import { query, queryOne } from "@/lib/db";
import { date, label, money } from "@/lib/format";
import { monthRange } from "@/lib/range";
import { change, lastTwelveMonths, monthly, periodSummary, previousPeriod } from "@/lib/finance";
import { Card, Empty, Stat, Tip, Warning } from "@/components/ui";
import { RangeForm } from "@/components/range-form";
import { MonthChart } from "@/components/month-chart";

export default async function AccountsSummary({ searchParams }: PageProps<"/accounts">) {
  const user = await requirePermission("accounts.view");
  const { from, to } = monthRange(await searchParams);
  const prev = previousPeriod(from, to);
  const year = lastTwelveMonths(to);
  const [s, p, months, byCat, open] = await Promise.all([
    periodSummary(from, to),
    periodSummary(prev.from, prev.to),
    monthly(year.from, year.to),
    query<{ category: string; total: string; n: number }>(
      `SELECT category, sum(amount) AS total, count(*)::int AS n FROM finance.office_expenses
        WHERE spent_on BETWEEN $1 AND $2 GROUP BY category ORDER BY sum(amount) DESC`, [from, to]),
    queryOne<{ receivable: string; payable_vendor: string; payable_office: string }>(
      `SELECT (SELECT coalesce(sum(balance) FILTER (WHERE balance > 0),0) FROM ops.booking_money) AS receivable,
              (SELECT coalesce(sum(amount),0) FROM finance.expenses WHERE NOT paid) AS payable_vendor,
              (SELECT coalesce(sum(amount),0) FROM finance.office_expenses WHERE NOT paid) AS payable_office`),
  ]);
  const payable = Number(open?.payable_vendor ?? 0) + Number(open?.payable_office ?? 0);
  const income = s.sales + s.kept;
  const qs = `from=${from}&to=${to}`;
  const line = (k: string, v: number, o: { strong?: boolean; minus?: boolean; note?: string } = {}) => (
    <tr>
      <td className={`td ${o.strong ? "font-bold" : ""}`}>{k}{o.note && <div className="text-xs font-normal text-neutral-500">{o.note}</div>}</td>
      <td className={`td text-right ${o.strong ? "font-bold" : ""}`}>{o.minus && v ? `− ${money(v)}` : money(v)}</td>
    </tr>);
  const officeTotal = byCat.reduce((t, c) => t + Number(c.total), 0);

  return (
    <>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <RangeForm from={from} to={to} />
        <div className="flex gap-2">
          <a href={`/files/report?${qs}`} className="btn-outline">⇩ Profit and loss PDF</a>
          {can(user, "data.export") && (
            <a href={`/files/export?${qs}&sheets=payments&sheets=office_expenses&sheets=expenses&sheets=receivables`} className="btn-outline">⇩ Excel</a>)}
        </div>
      </div>

      {s.missing_costs > 0 && (
        <Warning>
          <b>{s.missing_costs} trip{s.missing_costs === 1 ? "" : "s"} in this period {s.missing_costs === 1 ? "has" : "have"} no vendor costs yet</b> ({money(s.missing_sales)} of sales).
          Until their costs are added, profit below is too high. <Link href={`/expenses?${qs}&missing=1`} className="font-semibold underline">See which trips →</Link>
        </Warning>
      )}

      <div className="mb-4 grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat label="Net profit" value={money(s.net)} note={change(s.net, p.net, prev.label) ?? `${date(from)} – ${date(to)}`} />
        <Stat label="Money received" value={money(s.received - s.refunds)} note={[change(s.received - s.refunds, p.received - p.refunds, prev.label), s.refunds ? `after ${money(s.refunds)} refunds` : null].filter(Boolean).join(" · ") || "Payments taken in the period"} />
        <Link href="/accounts/receivables" className="block"><Stat label="Customers still owe us" value={money(open?.receivable)} note="All open bookings, today" /></Link>
        <Link href="/accounts/payables" className="block"><Stat label="We still owe (unpaid bills)" value={money(payable)} note={`Vendors ${money(open?.payable_vendor)} · Office ${money(open?.payable_office)}`} /></Link>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Profit and loss" action={<span className="text-xs text-neutral-500">Trips starting {date(from)} – {date(to)}</span>}>
          <table className="w-full"><tbody>
            {line("Sales", s.sales, { note: `${s.trips} trip${s.trips === 1 ? "" : "s"} · ${change(s.sales, p.sales, prev.label) ?? ""}` })}
            {s.kept > 0 || s.cancelled > 0 ? line("Kept from cancelled trips", s.kept, { note: `${s.cancelled} cancelled · money paid and not refunded` }) : null}
            {line("Vendor costs", s.costs, { minus: true, note: "Hotels, flights, transport, visas… for these trips" })}
            {line("Gross profit", s.gross, { strong: true, note: income > 0 ? `${Math.round((s.gross / income) * 100)}% of sales` : undefined })}
            {line("Office expenses", s.office, { minus: true, note: "Rent, salaries, bills, marketing…" })}
            {line("Net profit", s.net, { strong: true, note: income > 0 ? `${Math.round((s.net / income) * 100)}% of sales` : undefined })}
          </tbody></table>
          <Tip>Profit is counted in the month the trip starts. Net profit is what the business really earned after every cost.</Tip>
        </Card>

        <Card title="Cash flow" action={<span className="text-xs text-neutral-500">Money that actually moved {date(from)} – {date(to)}</span>}>
          <table className="w-full"><tbody>
            {line("Received from customers", s.received)}
            {s.refunds > 0 ? line("Refunded to customers", s.refunds, { minus: true }) : null}
            {line("Paid to vendors", s.vendor_paid, { minus: true })}
            {line("Office expenses paid", s.office_paid, { minus: true })}
            {line("Net cash", s.cash, { strong: true, note: change(s.cash, p.cash, prev.label) ?? undefined })}
          </tbody></table>
          <Tip>Cash is counted on the day money comes in or goes out. A customer paying in December for a January trip is December cash but January profit, so cash and profit are often different.</Tip>
        </Card>

        <Card title="Last 12 months" className="xl:col-span-2">
          <MonthChart rows={months} />
          <table className="mt-4 w-full">
            <thead><tr><th className="th">Month</th><th className="th text-right">Sales</th><th className="th text-right">Vendor costs</th><th className="th text-right">Office</th><th className="th text-right">Net profit</th><th className="th text-right">Net cash</th></tr></thead>
            <tbody>{[...months].reverse().map((m) => (
              <tr key={m.month}>
                <td className="td font-medium">{new Date(`${m.month}-01T00:00:00`).toLocaleDateString("en-GB", { month: "short", year: "numeric" })}</td>
                <td className="td text-right">{money(m.sales)}{m.kept ? <div className="text-xs text-neutral-500">+ {money(m.kept)} kept</div> : null}</td><td className="td text-right">{money(m.costs)}</td><td className="td text-right">{money(m.office)}</td>
                <td className={`td text-right font-semibold ${m.net < 0 ? "underline" : ""}`}>{money(m.net)}</td>
                <td className="td text-right">{money(m.received - m.paid_out)}</td>
              </tr>))}</tbody>
          </table>
        </Card>

        <Card title="Office expenses by category" action={<Link href={`/accounts/expenses?${qs}`} className="text-xs font-semibold hover:underline">Open →</Link>}>
          {byCat.length === 0 ? <Empty>No office expenses in this period.</Empty> : byCat.map((c) => {
            const pct = officeTotal ? Math.round((Number(c.total) / officeTotal) * 100) : 0;
            return (
              <div key={c.category} className="mb-3">
                <div className="mb-1 flex justify-between text-sm"><span>{label(c.category)} <span className="text-neutral-500">· {c.n} item{c.n === 1 ? "" : "s"}</span></span><span className="font-semibold">{money(c.total)} · {pct}%</span></div>
                <div className="h-2 rounded-full bg-neutral-100"><div className="h-2 rounded-full bg-neutral-950" style={{ width: `${pct}%` }} /></div>
              </div>);
          })}
        </Card>

        <Card title="What the words mean">
          <dl className="grid grid-cols-[9rem_1fr] gap-x-3 gap-y-2 text-sm">
            <dt className="font-semibold">Sales</dt><dd>Full price of trips starting in the period.</dd>
            <dt className="font-semibold">Vendor costs</dt><dd>What we pay hotels, airlines, transport and others for those trips.</dd>
            <dt className="font-semibold">Gross profit</dt><dd>Sales minus vendor costs.</dd>
            <dt className="font-semibold">Office expenses</dt><dd>Running the office: rent, salaries, bills, marketing.</dd>
            <dt className="font-semibold">Net profit</dt><dd>Gross profit minus office expenses. The real earning.</dd>
            <dt className="font-semibold">Money received</dt><dd>Cash and bank payments taken from customers, minus refunds.</dd>
            <dt className="font-semibold">Customers owe</dt><dd>Trip prices not yet paid.</dd>
            <dt className="font-semibold">We owe</dt><dd>Vendor and office bills not yet paid.</dd>
          </dl>
        </Card>
      </div>
    </>
  );
}
