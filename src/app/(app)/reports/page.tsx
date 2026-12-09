import { requirePermission, can } from "@/lib/dal";
import { periodSummary } from "@/lib/finance";
import { query, queryOne } from "@/lib/db";
import { money, todayISO } from "@/lib/format";
import { Card, Empty, PageHeader, Stat, Tip } from "@/components/ui";
import { first } from "@/components/pager";

export default async function ReportsPage({ searchParams }: PageProps<"/reports">) {
  const user = await requirePermission("reports.view");
  const raw = first((await searchParams).month);
  const month = raw && /^\d{4}-\d{2}$/.test(raw) ? raw : todayISO().slice(0, 7);
  const start = `${month}-01`;
  const end = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const money_view = can(user, "accounts.view");
  const [sum, fin, byStaff, byDest] = await Promise.all([
    queryOne<{ enquiries: number; paid: number; lost: number; bookings: number }>(
      `SELECT
         (SELECT count(*)::int FROM crm.enquiries WHERE created_at >= $1::date AND created_at < ($1::date + interval '1 month')) AS enquiries,
         (SELECT count(*)::int FROM crm.enquiries WHERE status = 'booked' AND created_at >= $1::date AND created_at < ($1::date + interval '1 month')) AS paid,
         (SELECT count(*)::int FROM crm.enquiries WHERE status = 'cancelled' AND created_at >= $1::date AND created_at < ($1::date + interval '1 month')) AS lost,
         (SELECT count(*)::int FROM ops.bookings WHERE created_at >= $1::date AND created_at < ($1::date + interval '1 month')) AS bookings`, [start]),
    money_view ? periodSummary(start, end) : Promise.resolve(null),
    query<{ name: string; enquiries: number; paid: number }>(
      `SELECT u.name, count(e.id)::int AS enquiries, count(e.id) FILTER (WHERE e.status = 'booked')::int AS paid
         FROM auth.users u LEFT JOIN crm.enquiries e ON e.assigned_to = u.id AND e.created_at >= $1::date AND e.created_at < ($1::date + interval '1 month')
        WHERE u.active GROUP BY u.id, u.name ORDER BY paid DESC, enquiries DESC`, [start]),
    query<{ destination: string; n: number; sales: string }>(
      `SELECT b.destination, count(*)::int AS n, sum(m.sale) AS sales FROM ops.bookings b JOIN ops.booking_money m ON m.id = b.id
        WHERE b.status <> 'cancelled' AND b.start_date BETWEEN $1::date AND $2::date
        GROUP BY b.destination ORDER BY count(*) DESC, sum(m.sale) DESC LIMIT 10`, [start, end]),
  ]);
  const conv = sum && sum.enquiries ? Math.round((sum.paid / sum.enquiries) * 100) : 0;
  return (
    <>
      <PageHeader title="Reports" subtitle="Monthly summary" action={<form className="flex gap-2"><input type="month" name="month" defaultValue={month} className="input" /><button className="btn-outline">Show</button></form>} />
      <div className="mb-4 grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat label="Enquiries" value={sum?.enquiries ?? 0} note={`${sum?.paid ?? 0} booked · ${sum?.lost ?? 0} cancelled · ${conv}% conversion`} />
        <Stat label="Bookings made" value={sum?.bookings ?? 0} note="Bookings created this month" />
        {fin && <Stat label="Sales" value={money(fin.sales)} note={`${fin.trips} trips starting this month`} />}
        {fin && <Stat label="Net profit" value={money(fin.net)} note={`Gross ${money(fin.gross)} − office ${money(fin.office)}`} />}
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Staff performance">
          {byStaff.length === 0 ? <Empty>No data.</Empty> : (
            <table className="w-full"><thead><tr><th className="th">Staff</th><th className="th">Enquiries</th><th className="th">Booked</th><th className="th">Conversion</th></tr></thead>
              <tbody>{byStaff.map((s) => (<tr key={s.name}><td className="td font-medium">{s.name}</td><td className="td">{s.enquiries}</td><td className="td">{s.paid}</td><td className="td">{s.enquiries ? Math.round((s.paid / s.enquiries) * 100) : 0}%</td></tr>))}</tbody></table>)}
        </Card>
        <Card title="Top destinations (trips starting this month)">
          {byDest.length === 0 ? <Empty>No bookings this month.</Empty> : (
            <table className="w-full"><thead><tr><th className="th">Destination</th><th className="th">Trips</th>{money_view && <th className="th">Sales</th>}</tr></thead>
              <tbody>{byDest.map((d) => (<tr key={d.destination}><td className="td font-medium">{d.destination}</td><td className="td">{d.n}</td>{money_view && <td className="td">{money(d.sales)}</td>}</tr>))}</tbody></table>)}
        </Card>
      </div>
      {fin && <Tip>Sales and profit here are the same numbers as Accounts: trips starting in this month. Enquiries and bookings made are counted by the day they were created.</Tip>}
    </>
  );
}
