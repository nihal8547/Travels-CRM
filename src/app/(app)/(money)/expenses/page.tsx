import Link from "next/link";
import { requirePermission } from "@/lib/dal";
import { query } from "@/lib/db";
import { date, money, todayISO } from "@/lib/format";
import { isRealDate } from "@/lib/forms";
import { Card, Empty, PageHeader, Stat, Tip } from "@/components/ui";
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

  const missing = first(sp.missing) === "1";
  // Bookings in the period (by trip start date) with their money from ops.booking_money,
  // the same numbers as Accounts. Window sums run before LIMIT, so totals cover every row.
  const rows = await query<{ id: string; name: string; destination: string; start_date: string; status: string; total_amount: string; sale: string; cost: string; cost_items: number; collected: string; paid_out: string;
    n: number; t_sales: string; t_cost: string; t_collected: string; t_paid_out: string; t_balance: string }>(
    `SELECT m.id, coalesce(b.traveller_name, c.name) AS name, b.destination, b.start_date::text, m.status, m.total_amount, m.sale, m.cost, m.cost_items,
            m.paid AS collected, m.cost_paid AS paid_out,
            count(*) OVER ()::int AS n, sum(m.sale) OVER () AS t_sales, sum(m.cost) OVER () AS t_cost,
            sum(m.paid) OVER () AS t_collected, sum(m.cost_paid) OVER () AS t_paid_out, sum(m.balance) OVER () AS t_balance
       FROM ops.booking_money m JOIN ops.bookings b ON b.id = m.id JOIN crm.customers c ON c.id = b.customer_id
      WHERE m.start_date BETWEEN $1 AND $2 AND (NOT $5 OR (m.status <> 'cancelled' AND m.cost_items = 0))
      ORDER BY m.profit DESC, m.id LIMIT $3 OFFSET $4`,
    [from, to, PAGE_SIZE + 1, (page - 1) * PAGE_SIZE, missing]);
  const t = rows[0];
  const sum = { n: t?.n ?? 0, sales: t?.t_sales ?? "0", cost: t?.t_cost ?? "0", collected: t?.t_collected ?? "0", paid_out: t?.t_paid_out ?? "0", balance: t?.t_balance ?? "0" };
  const sales = Number(sum?.sales ?? 0);
  const cost = Number(sum?.cost ?? 0);
  const profit = sales - cost;
  return (
    <>
      <PageHeader sub title="Trip profit" subtitle={`Trips starting ${date(from)} to ${date(to)} · add costs on each booking${missing ? " · only trips with no costs yet" : ""}`} action={
        <form className="flex flex-wrap items-end gap-2">
          <div><label className="lbl" htmlFor="from">From</label><input id="from" name="from" type="date" defaultValue={from} className="input" /></div>
          <div><label className="lbl" htmlFor="to">To</label><input id="to" name="to" type="date" defaultValue={to} className="input" /></div>
          <label className="flex items-center gap-1.5 pb-2 text-sm"><input type="checkbox" name="missing" value="1" defaultChecked={missing} /> No costs yet</label>
          <button className="btn-outline">Filter</button>
        </form>} />
      <div className="mb-4 grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat label="Sales" value={money(sales)} note={`${sum?.n ?? 0} bookings`} />
        <Stat label="Costs" value={money(cost)} note={`${money(sum?.paid_out)} paid to vendors`} />
        <Stat label="Profit" value={money(profit)} note={`Margin ${pct(profit, sales)}`} />
        <Stat label="Collected from customers" value={money(sum?.collected)} note={`${money(sum.balance)} still to collect`} />
      </div>
      <Card title="Profit per booking">
        {rows.length === 0 ? <Empty>No bookings in this period.</Empty> : (
          <table className="w-full">
            <thead><tr><th className="th">Booking</th><th className="th">Trip</th><th className="th text-right">Sale</th><th className="th text-right">Cost</th><th className="th text-right">Profit</th><th className="th text-right">Margin</th><th className="th text-right">Collected</th><th className="th text-right">Paid out</th></tr></thead>
            <tbody>{rows.slice(0, PAGE_SIZE).map((r) => {
              const p = Number(r.sale) - Number(r.cost);
              return (
                <tr key={r.id} className="row-link hover:bg-neutral-50">
                  <td className="td"><Link href={`/bookings/${r.id}`} className="row-main font-semibold hover:underline">#{r.id} · {r.destination}</Link><div className="text-xs text-neutral-500">{r.name}{r.status === "cancelled" ? " · cancelled (money kept)" : ""}</div></td>
                  <td className="td">{date(r.start_date)}</td>
                  <td className="td text-right">{money(r.sale)}</td>
                  <td className="td text-right">{r.cost_items === 0 ? <span className="text-xs font-bold">no costs yet</span> : money(r.cost)}</td>
                  <td className={`td text-right font-semibold ${p < 0 ? "underline" : ""}`}>{money(p)}</td>
                  <td className="td text-right">{pct(p, Number(r.sale))}</td>
                  <td className="td text-right">{money(r.collected)}</td>
                  <td className="td text-right">{money(r.paid_out)}</td>
                </tr>);
            })}</tbody>
          </table>)}
      </Card>
      <Tip>Profit per trip = sale minus vendor costs. Office expenses (rent, salaries) are not here; see Accounts for net profit. A cancelled trip shows the money we kept as its sale.</Tip>
      <Pager page={page} hasNext={rows.length > PAGE_SIZE} params={{ from, to, ...(missing ? { missing: "1" } : {}) }} />
    </>
  );
}
