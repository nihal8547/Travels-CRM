import Link from "next/link";
import { requirePermission } from "@/lib/dal";
import { query } from "@/lib/db";
import { date, money, todayISO } from "@/lib/format";
import { isRealDate } from "@/lib/forms";
import { Card, Empty, PageHeader, Stat } from "@/components/ui";
import { PAGE_SIZE, Pager, first, pageFrom } from "@/components/pager";

const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : "-");

export default async function ExpensesPage({ searchParams }: PageProps<"/expenses">) {
  await requirePermission("expenses.view");
  const sp = await searchParams;
  const today = todayISO();
  const fromQ = first(sp.from);
  const toQ = first(sp.to);
  const from = fromQ && isRealDate(fromQ) ? fromQ : today.slice(0, 8) + "01";
  const to = toQ && isRealDate(toQ) ? toQ : today.slice(0, 8) + String(new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0).getDate()).padStart(2, "0");
  const page = pageFrom(sp.page);

  // One query: bookings in the period (by trip start date) with their costs and payments,
  // and the period totals computed over all of them (window sums run before LIMIT).
  const rows = await query<{ id: string; name: string; destination: string; start_date: string; total_amount: string; cost: string; collected: string; paid_out: string;
    n: number; t_sales: string; t_cost: string; t_collected: string; t_paid_out: string }>(
    `WITH b AS (
       SELECT b.id, b.customer_id, b.destination, b.start_date, b.total_amount,
              coalesce((SELECT sum(amount) FROM finance.expenses e WHERE e.booking_id = b.id), 0) AS cost,
              coalesce((SELECT sum(amount) FROM finance.expenses e WHERE e.booking_id = b.id AND e.paid), 0) AS paid_out,
              coalesce((SELECT sum(amount) FROM finance.payments p WHERE p.booking_id = b.id), 0) AS collected
         FROM ops.bookings b
        WHERE b.status <> 'cancelled' AND b.start_date BETWEEN $1 AND $2)
     SELECT b.id, c.name, b.destination, b.start_date::text, b.total_amount, b.cost, b.collected, b.paid_out,
            count(*) OVER ()::int AS n, sum(b.total_amount) OVER () AS t_sales, sum(b.cost) OVER () AS t_cost,
            sum(b.collected) OVER () AS t_collected, sum(b.paid_out) OVER () AS t_paid_out
       FROM b JOIN crm.customers c ON c.id = b.customer_id
      ORDER BY b.total_amount - b.cost DESC, b.id LIMIT $3 OFFSET $4`,
    [from, to, PAGE_SIZE + 1, (page - 1) * PAGE_SIZE]);
  const t = rows[0];
  const sum = { n: t?.n ?? 0, sales: t?.t_sales ?? "0", cost: t?.t_cost ?? "0", collected: t?.t_collected ?? "0", paid_out: t?.t_paid_out ?? "0" };
  const sales = Number(sum?.sales ?? 0);
  const cost = Number(sum?.cost ?? 0);
  const profit = sales - cost;
  return (
    <>
      <PageHeader title="Expenses & Profit" subtitle={`Trips starting ${date(from)} to ${date(to)} · cancelled bookings left out · add costs on each booking`} action={
        <form className="flex items-end gap-2">
          <div><label className="lbl" htmlFor="from">From</label><input id="from" name="from" type="date" defaultValue={from} className="input" /></div>
          <div><label className="lbl" htmlFor="to">To</label><input id="to" name="to" type="date" defaultValue={to} className="input" /></div>
          <button className="btn-outline">Filter</button>
        </form>} />
      <div className="mb-4 grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat label="Sales" value={money(sales)} note={`${sum?.n ?? 0} bookings`} />
        <Stat label="Costs" value={money(cost)} note={`${money(sum?.paid_out)} paid to vendors`} />
        <Stat label="Profit" value={money(profit)} note={`Margin ${pct(profit, sales)}`} />
        <Stat label="Collected from customers" value={money(sum?.collected)} note={`${money(sales - Number(sum?.collected ?? 0))} still to collect`} />
      </div>
      <Card title="Profit per booking">
        {rows.length === 0 ? <Empty>No bookings in this period.</Empty> : (
          <table className="w-full">
            <thead><tr><th className="th">Booking</th><th className="th">Trip</th><th className="th text-right">Sale</th><th className="th text-right">Cost</th><th className="th text-right">Profit</th><th className="th text-right">Margin</th><th className="th text-right">Collected</th><th className="th text-right">Paid out</th></tr></thead>
            <tbody>{rows.slice(0, PAGE_SIZE).map((r) => {
              const p = Number(r.total_amount) - Number(r.cost);
              return (
                <tr key={r.id} className="hover:bg-neutral-50">
                  <td className="td"><Link href={`/bookings/${r.id}`} className="font-semibold hover:underline">#{r.id} · {r.destination}</Link><div className="text-xs text-neutral-500">{r.name}</div></td>
                  <td className="td">{date(r.start_date)}</td>
                  <td className="td text-right">{money(r.total_amount)}</td>
                  <td className="td text-right">{Number(r.cost) === 0 ? <span className="text-xs text-neutral-400">no costs yet</span> : money(r.cost)}</td>
                  <td className={`td text-right font-semibold ${p < 0 ? "underline" : ""}`}>{money(p)}</td>
                  <td className="td text-right">{pct(p, Number(r.total_amount))}</td>
                  <td className="td text-right">{money(r.collected)}</td>
                  <td className="td text-right">{money(r.paid_out)}</td>
                </tr>);
            })}</tbody>
          </table>)}
      </Card>
      <Pager page={page} hasNext={rows.length > PAGE_SIZE} params={{ from, to }} />
    </>
  );
}
