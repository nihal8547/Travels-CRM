import Link from "next/link";
import { requirePermission, can } from "@/lib/dal";
import { query, queryOne } from "@/lib/db";
import { money, date, time, todayISO } from "@/lib/format";
import { Badge, Card, Empty, Stat, TextLink } from "@/components/ui";
import { monthRange } from "@/lib/range";
import { change, periodSummary, previousPeriod } from "@/lib/finance";

export default async function Dashboard() {
  const user = await requirePermission("dashboard.view");
  const today = todayISO();

  // Four independent queries run in parallel: one round trip of waiting.
  const [kpi, enquiries, ops, dues, visas] = await Promise.all([
    queryOne<{ new_today: number; followups: number; overdue: number; paid_week: string; trips_today: number; bookings_week: number; no_costs: number }>(
      `SELECT
         (SELECT count(*)::int FROM crm.enquiries WHERE created_at::date = $1::date) AS new_today,
         (SELECT count(*)::int FROM crm.enquiries WHERE status = 'follow_up' AND follow_up_date <= $1::date) AS followups,
         (SELECT count(*)::int FROM crm.enquiries WHERE status = 'follow_up' AND follow_up_date < $1::date) AS overdue,
         (SELECT coalesce(sum(amount),0) FROM finance.money WHERE paid_at >= $1::date - 6) AS paid_week,
         (SELECT count(*)::int FROM ops.bookings WHERE created_at >= $1::date - 6) AS bookings_week,
         (SELECT count(*)::int FROM ops.booking_money WHERE status = 'confirmed' AND cost_items = 0 AND start_date BETWEEN $1::date AND $1::date + 14) AS no_costs,
         (SELECT count(*)::int FROM ops.bookings WHERE status = 'confirmed' AND start_date = $1::date) AS trips_today`,
      [today],
    ),
    query<{ id: string; name: string; phone: string; destination: string; travel_date: string | null; pax: number; staff: string | null; status: string }>(
      `SELECT e.id, coalesce(e.traveller_name, c.name) AS name, c.phone, e.destination, e.travel_date::text, e.pax, u.name AS staff, e.status
         FROM crm.enquiries e JOIN crm.customers c ON c.id = e.customer_id
         LEFT JOIN auth.users u ON u.id = e.assigned_to
        ORDER BY e.created_at DESC LIMIT 8`,
    ),
    query<{ id: string; op_time: string | null; title: string; type: string; staff: string | null; status: string }>(
      `SELECT o.id, o.op_time::text, o.title, o.type, u.name AS staff, o.status
         FROM ops.operations o LEFT JOIN auth.users u ON u.id = o.assigned_to
        WHERE o.op_date = $1::date ORDER BY o.op_time NULLS LAST LIMIT 8`,
      [today],
    ),
    query<{ id: string; name: string; balance: string; start_date: string }>(
      `SELECT b.id, coalesce(b.traveller_name, c.name) AS name, m.balance, b.start_date::text
         FROM ops.bookings b JOIN crm.customers c ON c.id = b.customer_id JOIN ops.booking_money m ON m.id = b.id
        WHERE b.status = 'confirmed' AND m.balance > 0 AND b.start_date <= $1::date + 14
        ORDER BY b.start_date LIMIT 5`,
      [today],
    ),
    can(user, "visas.view")
      ? queryOne<{ expiring: number; pending: number }>(
          `SELECT count(*) FILTER (WHERE status = 'approved' AND valid_until BETWEEN $1::date AND $1::date + 30)::int AS expiring,
                  count(*) FILTER (WHERE status = 'documents_pending')::int AS pending
             FROM crm.visas WHERE status IN ('approved','documents_pending')`, [today])
      : null,
  ]);
  const money_view = can(user, "accounts.view");
  const range = monthRange({});
  const prev = previousPeriod(range.from, range.to);
  const [fin, finPrev] = money_view ? await Promise.all([periodSummary(range.from, range.to), periodSummary(prev.from, prev.to)]) : [null, null];

  const hour = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hour12: false, timeZone: process.env.APP_TIMEZONE ?? "Asia/Qatar" }).format(new Date()));
  const greet = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{greet}, {user.name}</h1>
          <p className="text-sm text-neutral-500">{date(today)} · Here&apos;s what&apos;s happening today</p>
        </div>
        <form action="/customers" className="ml-auto">
          <input name="q" placeholder="Search customer or phone…" className="input w-72" />
        </form>
        {can(user, "enquiries.edit") && <Link href="/enquiries/new" className="btn">+ New Enquiry</Link>}
      </div>

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat label="New enquiries today" value={kpi?.new_today ?? 0} />
        <Stat label="Follow-ups due" value={kpi?.followups ?? 0} note={`${kpi?.overdue ?? 0} overdue`} />
        {money_view ? <Stat label="Money received (last 7 days)" value={money(kpi?.paid_week)} /> : <Stat label="New bookings (last 7 days)" value={kpi?.bookings_week ?? 0} />}
        <Stat label="Trips starting today" value={kpi?.trips_today ?? 0} />
      </div>

      {fin && finPrev && (
        <Link href="/accounts" className="card grid grid-cols-2 gap-4 p-5 hover:border-neutral-950 xl:grid-cols-4">
          <div><p className="text-xs text-neutral-500">Net profit this month</p><p className="text-xl font-bold">{money(fin.net)}</p><p className="text-xs text-neutral-500">{change(fin.net, finPrev.net, prev.label) ?? "-"}</p></div>
          <div><p className="text-xs text-neutral-500">Sales this month</p><p className="text-xl font-bold">{money(fin.sales)}</p><p className="text-xs text-neutral-500">{change(fin.sales, finPrev.sales, prev.label) ?? "-"}</p></div>
          <div><p className="text-xs text-neutral-500">Money received this month</p><p className="text-xl font-bold">{money(fin.received - fin.refunds)}</p><p className="text-xs text-neutral-500">{change(fin.received - fin.refunds, finPrev.received - finPrev.refunds, prev.label) ?? "-"}</p></div>
          <div><p className="text-xs text-neutral-500">All costs this month</p><p className="text-xl font-bold">{money(fin.costs + fin.office)}</p><p className="text-xs text-neutral-500">Vendor {money(fin.costs)} · Office {money(fin.office)}</p></div>
        </Link>
      )}

      <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
        <Card title="Recent enquiries" action={<TextLink href="/enquiries">View all →</TextLink>}>
          {enquiries.length === 0 ? <Empty>No enquiries yet.</Empty> : (
            <table className="w-full">
              <thead><tr><th className="th">Customer</th><th className="th">Destination</th><th className="th">Travel date</th><th className="th">Pax</th><th className="th">Assigned</th><th className="th">Status</th></tr></thead>
              <tbody>
                {enquiries.map((e) => (
                  <tr key={e.id} className="row-link hover:bg-neutral-50">
                    <td className="td"><Link href={`/enquiries/${e.id}`} className="row-main font-semibold hover:underline">{e.name}</Link><div className="text-xs text-neutral-500">{e.phone}</div></td>
                    <td className="td">{e.destination}</td>
                    <td className="td">{date(e.travel_date)}</td>
                    <td className="td">{e.pax}</td>
                    <td className="td">{e.staff ?? "-"}</td>
                    <td className="td"><Badge value={e.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
        <div className="space-y-4">
          <Card title="Today's operations" action={<TextLink href="/operations">Open →</TextLink>}>
            {ops.length === 0 ? <Empty>Nothing scheduled today.</Empty> : ops.map((o) => (
              <div key={o.id} className="flex items-center gap-3 border-b border-neutral-100 py-2.5 text-sm last:border-0">
                <span className="w-12 font-bold">{time(o.op_time)}</span>
                <span className={`h-2 w-2 rounded-full ${o.status === "done" ? "bg-neutral-300" : "bg-neutral-950"}`} />
                <span className={o.status === "done" ? "text-neutral-400 line-through" : ""}>{o.title}</span>
                <span className="ml-auto text-xs text-neutral-500">{o.staff ?? ""}</span>
              </div>
            ))}
          </Card>
          <Card title="Alerts">
            {(kpi?.overdue ?? 0) > 0 && (
              <Link href="/enquiries?status=follow_up" className="mb-2 block rounded-lg border-l-[3px] border-neutral-950 bg-neutral-100 px-3 py-2 text-sm">
                {kpi?.overdue} follow-up{kpi?.overdue === 1 ? "" : "s"} overdue
              </Link>
            )}
            {dues.map((d) => (
              <Link key={d.id} href={`/bookings/${d.id}`} className="mb-2 block rounded-lg border-l-[3px] border-neutral-950 bg-neutral-100 px-3 py-2 text-sm">
                Balance {money(d.balance)} due from {d.name} (trip {date(d.start_date)})
              </Link>
            ))}
            {can(user, "expenses.view") && (kpi?.no_costs ?? 0) > 0 && (
              <Link href="/expenses?missing=1" className="mb-2 block rounded-lg border-l-[3px] border-neutral-950 bg-neutral-100 px-3 py-2 text-sm">
                {kpi?.no_costs} trip{kpi?.no_costs === 1 ? "" : "s"} in the next 14 days with no vendor costs entered
              </Link>
            )}
            {(visas?.expiring ?? 0) > 0 && (
              <Link href="/visas?view=expiring" className="mb-2 block rounded-lg border-l-[3px] border-neutral-950 bg-neutral-100 px-3 py-2 text-sm">
                {visas?.expiring} visa{visas?.expiring === 1 ? "" : "s"} expiring in the next 30 days
              </Link>
            )}
            {(visas?.pending ?? 0) > 0 && (
              <Link href="/visas?status=documents_pending&view=all" className="mb-2 block rounded-lg border-l-[3px] border-neutral-950 bg-neutral-100 px-3 py-2 text-sm">
                {visas?.pending} visa application{visas?.pending === 1 ? "" : "s"} waiting for documents
              </Link>
            )}
            {(kpi?.overdue ?? 0) === 0 && dues.length === 0 && !kpi?.no_costs && !visas?.expiring && !visas?.pending && <Empty>No alerts. All good.</Empty>}
          </Card>
        </div>
      </div>
    </div>
  );
}
