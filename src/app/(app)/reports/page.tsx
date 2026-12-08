import { requirePermission } from "@/lib/dal";
import { query, queryOne } from "@/lib/db";
import { money, todayISO } from "@/lib/format";
import { Card, Empty, PageHeader, Stat } from "@/components/ui";
import { first } from "@/components/pager";

export default async function ReportsPage({ searchParams }: PageProps<"/reports">) {
  await requirePermission("reports.view");
  const raw = first((await searchParams).month);
  const month = raw && /^\d{4}-\d{2}$/.test(raw) ? raw : todayISO().slice(0, 7);
  const start = `${month}-01`;
  const [sum, byStaff, byDest] = await Promise.all([
    queryOne<{ enquiries: number; paid: number; lost: number; bookings: number; sales: string; collected: string; profit: string }>(
      `SELECT
         (SELECT count(*)::int FROM crm.enquiries WHERE created_at >= $1::date AND created_at < ($1::date + interval '1 month')) AS enquiries,
         (SELECT count(*)::int FROM crm.enquiries WHERE status = 'booked' AND created_at >= $1::date AND created_at < ($1::date + interval '1 month')) AS paid,
         (SELECT count(*)::int FROM crm.enquiries WHERE status = 'cancelled' AND created_at >= $1::date AND created_at < ($1::date + interval '1 month')) AS lost,
         (SELECT count(*)::int FROM ops.bookings WHERE status <> 'cancelled' AND created_at >= $1::date AND created_at < ($1::date + interval '1 month')) AS bookings,
         (SELECT coalesce(sum(total_amount),0) FROM ops.bookings WHERE status <> 'cancelled' AND created_at >= $1::date AND created_at < ($1::date + interval '1 month')) AS sales,
         (SELECT coalesce(sum(amount),0) FROM finance.payments WHERE paid_at >= $1::date AND paid_at < ($1::date + interval '1 month')) AS collected,
         (SELECT coalesce(sum(b.total_amount - p.cost * b.pax),0) FROM ops.bookings b JOIN ops.packages p ON p.id = b.package_id
           WHERE b.status <> 'cancelled' AND b.created_at >= $1::date AND b.created_at < ($1::date + interval '1 month')) AS profit`, [start]),
    query<{ name: string; enquiries: number; paid: number }>(
      `SELECT u.name, count(e.id)::int AS enquiries, count(e.id) FILTER (WHERE e.status = 'booked')::int AS paid
         FROM auth.users u LEFT JOIN crm.enquiries e ON e.assigned_to = u.id AND e.created_at >= $1::date AND e.created_at < ($1::date + interval '1 month')
        WHERE u.active GROUP BY u.id, u.name ORDER BY paid DESC, enquiries DESC`, [start]),
    query<{ destination: string; n: number; sales: string }>(
      `SELECT destination, count(*)::int AS n, sum(total_amount) AS sales FROM ops.bookings
        WHERE status <> 'cancelled' AND created_at >= $1::date AND created_at < ($1::date + interval '1 month')
        GROUP BY destination ORDER BY sales DESC LIMIT 10`, [start]),
  ]);
  const conv = sum && sum.enquiries ? Math.round((sum.paid / sum.enquiries) * 100) : 0;
  return (
    <>
      <PageHeader title="Reports" subtitle="Monthly summary" action={<form className="flex gap-2"><input type="month" name="month" defaultValue={month} className="input" /><button className="btn-outline">Show</button></form>} />
      <div className="mb-4 grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat label="Enquiries" value={sum?.enquiries ?? 0} note={`${sum?.paid ?? 0} booked · ${sum?.lost ?? 0} cancelled · ${conv}% conversion`} />
        <Stat label="Bookings" value={sum?.bookings ?? 0} />
        <Stat label="Sales (booked)" value={money(sum?.sales)} note={`Collected ${money(sum?.collected)}`} />
        <Stat label="Est. profit (package bookings)" value={money(sum?.profit)} note="Price minus package cost × pax" />
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Staff performance">
          {byStaff.length === 0 ? <Empty>No data.</Empty> : (
            <table className="w-full"><thead><tr><th className="th">Staff</th><th className="th">Enquiries</th><th className="th">Booked</th><th className="th">Conversion</th></tr></thead>
              <tbody>{byStaff.map((s) => (<tr key={s.name}><td className="td font-medium">{s.name}</td><td className="td">{s.enquiries}</td><td className="td">{s.paid}</td><td className="td">{s.enquiries ? Math.round((s.paid / s.enquiries) * 100) : 0}%</td></tr>))}</tbody></table>)}
        </Card>
        <Card title="Top destinations">
          {byDest.length === 0 ? <Empty>No bookings this month.</Empty> : (
            <table className="w-full"><thead><tr><th className="th">Destination</th><th className="th">Bookings</th><th className="th">Sales</th></tr></thead>
              <tbody>{byDest.map((d) => (<tr key={d.destination}><td className="td font-medium">{d.destination}</td><td className="td">{d.n}</td><td className="td">{money(d.sales)}</td></tr>))}</tbody></table>)}
        </Card>
      </div>
    </>
  );
}
