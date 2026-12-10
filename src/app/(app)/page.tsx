import Link from "next/link";
import { requirePermission, can } from "@/lib/dal";
import { query, queryOne } from "@/lib/db";
import { money, date, time, todayISO } from "@/lib/format";
import { Badge, Card, Empty, Stat, TextLink } from "@/components/ui";
import { ContactButtons } from "@/components/contact";
import { monthRange } from "@/lib/range";
import { change, periodSummary, previousPeriod } from "@/lib/finance";
import { toggleOperation } from "./bookings/actions";

type Todo = {
  key: string; sort: string; time?: string | null; title: string; sub: string; href: string;
  phone?: string | null; waText?: string; opId?: string; late?: boolean;
};

// "My day": what this person has to do today, then what's coming. "Everyone"
// shows the whole office. Each block only loads if the role may see it.
export default async function MyDay({ searchParams }: PageProps<"/">) {
  const user = await requirePermission("dashboard.view");
  const everyone = (await searchParams).who === "all";
  const today = todayISO();
  const me = everyone ? null : user.id;
  // A lead is mine if assigned to me; a new lead with nobody on it is everyone's.
  const leadMine = `($2::bigint IS NULL OR e.assigned_to = $2 OR (e.status = 'new' AND e.assigned_to IS NULL))`;
  // A trip is mine if its lead is assigned to me, or I created it.
  const tripMine = `($2::bigint IS NULL OR coalesce(e.assigned_to, b.created_by) = $2)`;
  const seeLeads = can(user, "enquiries.view"), seeTrips = can(user, "bookings.view");

  const [kpi, followups, newLeads, ops, collect, visas, leaving, target, alerts] = await Promise.all([
    queryOne<{ new_leads: number; followups: number; overdue: number; trips_week: number; sales_month: string }>(
      `SELECT
         (SELECT count(*)::int FROM crm.enquiries e WHERE e.status = 'new' AND ${leadMine}) AS new_leads,
         (SELECT count(*)::int FROM crm.enquiries e WHERE e.status = 'follow_up' AND e.follow_up_date <= $1::date AND ${leadMine}) AS followups,
         (SELECT count(*)::int FROM crm.enquiries e WHERE e.status = 'follow_up' AND e.follow_up_date < $1::date AND ${leadMine}) AS overdue,
         (SELECT count(*)::int FROM ops.bookings b LEFT JOIN crm.enquiries e ON e.id = b.enquiry_id
           WHERE b.status = 'confirmed' AND b.start_date BETWEEN $1::date AND $1::date + 7 AND ${tripMine}) AS trips_week,
         (SELECT coalesce(sum(m.sale), 0) FROM ops.booking_money m JOIN ops.bookings b ON b.id = m.id LEFT JOIN crm.enquiries e ON e.id = b.enquiry_id
           WHERE b.created_at >= date_trunc('month', $1::date) AND ${tripMine}) AS sales_month`, [today, me]),
    seeLeads ? query<{ id: string; name: string; phone: string; destination: string; follow_up_date: string; days: number }>(
      `SELECT e.id, coalesce(e.traveller_name, c.name) AS name, c.phone, e.destination, e.follow_up_date::text, ($1::date - e.follow_up_date) AS days
         FROM crm.enquiries e JOIN crm.customers c ON c.id = e.customer_id
        WHERE e.status = 'follow_up' AND e.follow_up_date <= $1::date AND ${leadMine}
        ORDER BY e.follow_up_date LIMIT 15`, [today, me]) : [],
    seeLeads ? query<{ id: string; name: string; phone: string; destination: string; pax: number; source: string; created_at: string }>(
      `SELECT e.id, coalesce(e.traveller_name, c.name) AS name, c.phone, e.destination, e.pax, e.source, e.created_at::text
         FROM crm.enquiries e JOIN crm.customers c ON c.id = e.customer_id
        WHERE e.status = 'new' AND e.created_at < $1::date + 1 AND ${leadMine} ORDER BY e.created_at LIMIT 5`, [today, me]) : [],
    can(user, "operations.view") ? query<{ id: string; op_date: string; op_time: string | null; title: string; booking_id: string | null; staff: string | null }>(
      `SELECT o.id, o.op_date::text, o.op_time::text, o.title, o.booking_id, u.name AS staff
         FROM ops.operations o LEFT JOIN auth.users u ON u.id = o.assigned_to
        WHERE o.status = 'pending' AND o.op_date <= $1::date AND o.op_date >= $1::date - 7
          AND ($2::bigint IS NULL OR o.assigned_to = $2 OR o.assigned_to IS NULL)
        ORDER BY o.op_date, o.op_time NULLS LAST LIMIT 15`, [today, me]) : [],
    seeTrips ? query<{ id: string; name: string; phone: string; destination: string; start_date: string; balance: string }>(
      `SELECT b.id, coalesce(b.traveller_name, c.name) AS name, c.phone, b.destination, b.start_date::text, m.balance
         FROM ops.bookings b JOIN crm.customers c ON c.id = b.customer_id JOIN ops.booking_money m ON m.id = b.id
         LEFT JOIN crm.enquiries e ON e.id = b.enquiry_id
        WHERE b.status = 'confirmed' AND m.balance > 0 AND b.start_date <= $1::date + 14 AND ${tripMine}
        ORDER BY b.start_date LIMIT 10`, [today, me]) : [],
    can(user, "visas.view") ? query<{ id: string; traveller: string; country: string; phone: string }>(
      `SELECT v.id, v.traveller, v.country, c.phone FROM crm.visas v JOIN crm.customers c ON c.id = v.customer_id
        WHERE v.status = 'documents_pending' AND ($1::bigint IS NULL OR v.assigned_to = $1)
        ORDER BY v.created_at LIMIT 10`, [me]) : [],
    seeTrips ? query<{ id: string; name: string; destination: string; start_date: string; pax: number; balance: string; first_op: string | null }>(
      `SELECT b.id, coalesce(b.traveller_name, c.name) AS name, b.destination, b.start_date::text, b.pax, m.balance,
              (SELECT o.title || ' ' || to_char(o.op_time, 'HH24:MI') FROM ops.operations o WHERE o.booking_id = b.id AND o.op_date = b.start_date ORDER BY o.op_time NULLS LAST LIMIT 1) AS first_op
         FROM ops.bookings b JOIN crm.customers c ON c.id = b.customer_id JOIN ops.booking_money m ON m.id = b.id
         LEFT JOIN crm.enquiries e ON e.id = b.enquiry_id
        WHERE b.status = 'confirmed' AND b.start_date BETWEEN $1::date AND $1::date + 7 AND ${tripMine}
        ORDER BY b.start_date LIMIT 8`, [today, me]) : [],
    me ? queryOne<{ target_amount: string }>(
      "SELECT target_amount FROM finance.staff_targets WHERE user_id = $1 AND month = date_trunc('month', $2::date)::date", [me, today]) : null,
    queryOne<{ no_costs: number; expiring: number }>(
      `SELECT (SELECT count(*)::int FROM ops.booking_money WHERE status = 'confirmed' AND cost_items = 0 AND start_date BETWEEN $1::date AND $1::date + 14) AS no_costs,
              (SELECT count(*)::int FROM crm.visas WHERE status = 'approved' AND valid_until BETWEEN $1::date AND $1::date + 30) AS expiring`, [today]),
  ]);

  const moneyView = can(user, "accounts.view");
  const range = monthRange({});
  const prev = previousPeriod(range.from, range.to);
  const [fin, finPrev] = moneyView && everyone ? await Promise.all([periodSummary(range.from, range.to), periodSummary(prev.from, prev.to)]) : [null, null];

  // One to-do list, in the order a person would work through it.
  const todos: Todo[] = [
    ...ops.map((o) => ({
      key: `o${o.id}`, sort: `0${o.op_date}${o.op_time ?? "99"}`, time: o.op_date < today ? "Late" : time(o.op_time), late: o.op_date < today,
      title: o.title, sub: [o.op_date < today ? `was due ${date(o.op_date)}` : "Task", o.staff ?? "not assigned", o.booking_id ? `Trip #${o.booking_id}` : null].filter(Boolean).join(" · "),
      href: o.booking_id ? `/bookings/${o.booking_id}` : `/operations?view=day&date=${o.op_date}`, opId: o.id,
    })),
    ...followups.map((f) => ({
      key: `f${f.id}`, sort: `1${f.follow_up_date}`, late: f.days > 0, time: f.days > 0 ? "Late" : "Today",
      title: `Follow up ${f.name} · ${f.destination}`, sub: f.days > 0 ? `Lead · overdue ${f.days} day${f.days === 1 ? "" : "s"}` : "Lead · follow-up today",
      href: `/enquiries/${f.id}`, phone: f.phone,
    })),
    ...newLeads.map((l) => ({
      key: `n${l.id}`, sort: `2${l.created_at}`, time: "New",
      title: `Reply to ${l.name} · ${l.destination}`, sub: `New lead · ${l.pax} pax · via ${l.source.replace("_", "-")} · ${date(l.created_at)}`,
      href: `/enquiries/${l.id}`, phone: l.phone,
    })),
    ...collect.map((c) => ({
      key: `c${c.id}`, sort: `3${c.start_date}`, time: "Money",
      title: `Collect ${money(c.balance)} from ${c.name}`, sub: `Trip #${c.id} · ${c.destination} · ${c.start_date < today ? "started" : "leaves"} ${date(c.start_date)}`,
      href: `/bookings/${c.id}`, phone: c.phone,
      waText: `Hello ${c.name}, a friendly reminder: the balance of ${money(c.balance)} for your ${c.destination} trip on ${date(c.start_date)} is due. Thank you!`,
    })),
    ...visas.map((v) => ({
      key: `v${v.id}`, sort: `4${v.id}`, time: "Visa",
      title: `Get documents for ${v.traveller}'s ${v.country} visa`, sub: "Visa · waiting for documents", href: `/visas/${v.id}`, phone: v.phone,
    })),
  ].sort((a, b) => a.sort.localeCompare(b.sort));

  const salesTarget = Number(target?.target_amount ?? 0);
  const sales = Number(kpi?.sales_month ?? 0);
  const firstName = user.name.split(" ")[0];
  const scope = (who: "me" | "all", text: string) => (
    <Link href={who === "all" ? "/?who=all" : "/"} aria-current={(who === "all") === everyone ? "page" : undefined}
      className={`rounded-md px-3 py-1.5 text-sm font-semibold ${(who === "all") === everyone ? "bg-neutral-950 text-white" : "text-neutral-600 hover:text-neutral-950"}`}>{text}</Link>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">{everyone ? "Today in the office" : `My day, ${firstName}`}</h1>
          <p className="text-sm text-neutral-500">
            {new Date(today + "T00:00:00").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short" })} · {todos.length === 0 ? "nothing waiting" : `${todos.length} thing${todos.length === 1 ? "" : "s"} to do`}{leaving.length ? ` · ${leaving.length} trip${leaving.length === 1 ? "" : "s"} leaving this week` : ""}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-1 rounded-lg border border-neutral-300 bg-white p-0.5" role="group" aria-label="Whose work">
          {scope("me", "Me")}{scope("all", "Everyone")}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Stat label={everyone ? "New leads" : "My new leads"} value={kpi?.new_leads ?? 0} note="reply within the hour" />
        <Stat label={everyone ? "Follow-ups due" : "My follow-ups due"} value={kpi?.followups ?? 0} note={`${kpi?.overdue ?? 0} overdue`} />
        <Stat label="Trips leaving in 7 days" value={kpi?.trips_week ?? 0} note={(() => { const n = leaving.filter((b) => Number(b.balance) > 0).length; return n ? `${n} still owe money` : leaving.length ? "all paid" : "none this week"; })()} />
        <Stat label={everyone ? "Booked this month" : "My bookings this month"} value={money(sales)}
          note={salesTarget > 0 ? `${Math.round((sales / salesTarget) * 100)}% of ${money(salesTarget)} target` : "value of trips booked"} />
      </div>

      {fin && finPrev && (
        <Link href="/accounts" className="card grid grid-cols-2 gap-4 p-5 hover:border-neutral-950 xl:grid-cols-4">
          <div><p className="text-xs text-neutral-500">Net profit this month</p><p className="text-xl font-bold">{money(fin.net)}</p><p className="text-xs text-neutral-500">{change(fin.net, finPrev.net, prev.label) ?? "-"}</p></div>
          <div><p className="text-xs text-neutral-500">Sales this month</p><p className="text-xl font-bold">{money(fin.sales)}</p><p className="text-xs text-neutral-500">{change(fin.sales, finPrev.sales, prev.label) ?? "-"}</p></div>
          <div><p className="text-xs text-neutral-500">Money received this month</p><p className="text-xl font-bold">{money(fin.received - fin.refunds)}</p><p className="text-xs text-neutral-500">{change(fin.received - fin.refunds, finPrev.received - finPrev.refunds, prev.label) ?? "-"}</p></div>
          <div><p className="text-xs text-neutral-500">All costs this month</p><p className="text-xl font-bold">{money(fin.costs + fin.office)}</p><p className="text-xs text-neutral-500">Suppliers {money(fin.costs)} · Office {money(fin.office)}</p></div>
        </Link>
      )}

      <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
        <Card title="To do" action={<TextLink href="/operations?view=day">Today&apos;s tasks →</TextLink>}>
          {todos.length === 0 ? <Empty>Nothing waiting. Well done.</Empty> : (
            <ul>
              {todos.map((t) => (
                <li key={t.key} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-neutral-100 py-3 first:border-0 sm:flex-nowrap">
                  {t.opId && can(user, "operations.edit") ? (
                    <form action={toggleOperation}><input type="hidden" name="id" value={t.opId} />
                      <button aria-label={`Mark "${t.title}" done`} title="Mark done" className="flex h-5 w-5 items-center justify-center rounded border-[1.5px] border-neutral-400 hover:border-neutral-950" />
                    </form>
                  ) : <span className="h-5 w-5 shrink-0" aria-hidden />}
                  <span className={`hidden w-12 shrink-0 text-xs font-bold sm:block ${t.late ? "text-neutral-950 underline" : "text-neutral-500"}`}>{t.time}</span>
                  <Link href={t.href} className="min-w-0 flex-1 hover:underline">
                    <span className={`block text-[11px] font-bold sm:hidden ${t.late ? "underline" : "text-neutral-500"}`}>{t.time}</span>
                    <span className="block text-sm font-semibold">{t.title}</span>
                    <span className="block text-xs text-neutral-500">{t.sub}</span>
                  </Link>
                  <span className="flex shrink-0 basis-full gap-1.5 pl-8 sm:basis-auto sm:pl-0">
                    {t.phone ? <ContactButtons phone={t.phone} text={t.waText} small /> : <Link href={t.href} className="rounded-md border border-neutral-300 bg-white px-2 py-1 text-xs font-semibold hover:bg-neutral-100">Open</Link>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div className="space-y-4">
          {seeTrips && (
            <Card title="Leaving this week" action={<TextLink href="/operations">Calendar →</TextLink>}>
              {leaving.length === 0 ? <Empty>No trips in the next 7 days.</Empty> : leaving.map((b) => (
                <Link key={b.id} href={`/bookings/${b.id}`} className="flex items-center gap-3 border-t border-neutral-100 py-2.5 text-sm first:border-0 hover:bg-neutral-50">
                  <span className="w-14 shrink-0 font-bold">{date(b.start_date).slice(0, 6)}</span>
                  <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{b.name} · {b.destination}</span>
                    <span className="block truncate text-xs text-neutral-500">{b.pax} pax{b.first_op ? ` · ${b.first_op}` : ""}</span></span>
                  {Number(b.balance) > 0 ? <span className="shrink-0 rounded-full border border-neutral-300 px-2 py-0.5 text-[11px] font-semibold">Owes {money(b.balance)}</span> : <Badge value="paid" />}
                </Link>
              ))}
            </Card>
          )}
          {(alerts?.no_costs || alerts?.expiring) && can(user, "expenses.view") ? (
            <Card title="Needs attention">
              {(alerts?.no_costs ?? 0) > 0 && <Link href="/expenses?missing=1" className="mb-2 block rounded-lg border-l-[3px] border-neutral-950 bg-neutral-100 px-3 py-2 text-sm">{alerts?.no_costs} trip{alerts?.no_costs === 1 ? "" : "s"} in the next 14 days with no supplier costs entered</Link>}
              {(alerts?.expiring ?? 0) > 0 && can(user, "visas.view") && <Link href="/visas?view=expiring" className="block rounded-lg border-l-[3px] border-neutral-950 bg-neutral-100 px-3 py-2 text-sm">{alerts?.expiring} visa{alerts?.expiring === 1 ? "" : "s"} expiring in the next 30 days</Link>}
            </Card>
          ) : null}
          {seeLeads && (
            <Card title="Leads" action={<TextLink href="/enquiries">Board →</TextLink>}>
              <p className="text-sm text-neutral-600">{kpi?.new_leads ?? 0} new, {kpi?.followups ?? 0} follow-ups due. Open the board to move leads between stages.</p>
              {can(user, "enquiries.edit") && <Link href="/enquiries/new" className="btn mt-3">+ New lead</Link>}
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
