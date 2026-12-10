import Link from "next/link";
import { requirePermission, can } from "@/lib/dal";
import { query } from "@/lib/db";
import { getStaff, getVendors, asOptions } from "@/lib/lookups";
import { label, time, todayISO } from "@/lib/format";
import { ActionForm, Submit } from "@/components/action-form";
import { Field } from "@/components/field";
import { Card, Empty, PageHeader } from "@/components/ui";
import { first } from "@/components/pager";
import { addOperation, toggleOperation } from "../bookings/actions";

function shift(d: string, days: number) {
  const x = new Date(d + "T00:00:00Z");
  x.setUTCDate(x.getUTCDate() + days);
  return x.toISOString().slice(0, 10);
}

export default async function OperationsPage({ searchParams }: PageProps<"/operations">) {
  const user = await requirePermission("operations.view");
  const sp = await searchParams;
  const raw = first(sp.date);
  const day = raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : todayISO();
  if (first(sp.view) !== "day") return <Week user={user} day={day} />;
  const [ops, trips, staff, vendors] = await Promise.all([
    query<{ id: string; op_time: string | null; type: string; title: string; status: string; staff: string | null; vendor: string | null; booking_id: string | null; customer: string | null }>(
      `SELECT o.id, o.op_time::text, o.type, o.title, o.status, u.name AS staff, v.name AS vendor, o.booking_id, c.name AS customer
         FROM ops.operations o LEFT JOIN auth.users u ON u.id = o.assigned_to LEFT JOIN ops.vendors v ON v.id = o.vendor_id
         LEFT JOIN ops.bookings b ON b.id = o.booking_id LEFT JOIN crm.customers c ON c.id = b.customer_id
        WHERE o.op_date = $1 ORDER BY o.op_time NULLS LAST, o.id`, [day]),
    query<{ id: string; name: string; destination: string; kind: string; pax: number }>(
      `SELECT b.id, c.name, b.destination, CASE WHEN b.start_date = $1 THEN 'departure' ELSE 'return' END AS kind, b.pax
         FROM ops.bookings b JOIN crm.customers c ON c.id = b.customer_id
        WHERE b.status = 'confirmed' AND (b.start_date = $1 OR b.end_date = $1) ORDER BY kind, c.name`, [day]),
    getStaff(),
    getVendors(),
  ]);
  return (
    <>
      <PageHeader title="Calendar" subtitle={new Date(day + "T00:00:00").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })} action={
        <div className="flex flex-wrap items-center gap-2">
          <ViewSwitch day={day} view="day" />
          <Link href={`?view=day&date=${shift(day, -1)}`} className="btn-outline" aria-label="Previous day">←</Link>
          <form><input type="hidden" name="view" value="day" /><input type="date" name="date" defaultValue={day} aria-label="Pick a day" className="input" /></form>
          <Link href={`?view=day&date=${shift(day, 1)}`} className="btn-outline" aria-label="Next day">→</Link>
          <Link href="?view=day" className="btn-outline">Today</Link>
        </div>} />
      <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
        <Card title={`Tasks (${ops.filter((o) => o.status === "done").length}/${ops.length} done)`}>
          {ops.length === 0 ? <Empty>No tasks for this day.</Empty> : ops.map((o) => (
            <div key={o.id} className="flex items-center gap-3 border-b border-neutral-100 py-3 text-sm last:border-0">
              <span className="w-12 font-bold">{time(o.op_time)}</span>
              <span className={`h-2 w-2 rounded-full ${o.status === "done" ? "bg-neutral-300" : "bg-neutral-950"}`} />
              <div className={`flex-1 ${o.status === "done" ? "text-neutral-400 line-through" : ""}`}>
                <p>{label(o.type)} · {o.title}</p>
                <p className="text-xs text-neutral-500">{[o.customer, o.vendor].filter(Boolean).join(" · ")}{o.booking_id && <> · <Link href={`/bookings/${o.booking_id}`} className="hover:underline">Trip #{o.booking_id}</Link></>}</p>
              </div>
              <span className="text-xs text-neutral-500">{o.staff ?? "Unassigned"}</span>
              {can(user, "operations.edit") && <form action={toggleOperation}><input type="hidden" name="id" value={o.id} /><button className="rounded border border-neutral-300 px-2 py-1 text-xs hover:bg-neutral-100">{o.status === "done" ? "Undo" : "Done"}</button></form>}
            </div>))}
        </Card>
        <div className="space-y-4">
          <Card title="Trips starting or ending">
            {trips.length === 0 ? <Empty>None.</Empty> : trips.map((t) => (
              <Link key={t.id + t.kind} href={`/bookings/${t.id}`} className="flex justify-between border-b border-neutral-100 py-2 text-sm last:border-0 hover:bg-neutral-50">
                <span>{t.name} · {t.destination} · {t.pax} pax</span><span className="text-xs text-neutral-500 capitalize">{t.kind}</span>
              </Link>))}
          </Card>
          {can(user, "operations.edit") && <Card title="Add task">
            <ActionForm action={addOperation} resetOnSuccess className="grid grid-cols-2 gap-3">
              <Field label="Date" name="op_date" type="date" required defaultValue={day} />
              <Field label="Time" name="op_time" type="time" />
              <Field label="Type" name="type" required defaultValue="other" options={["pickup", "departure", "arrival", "hotel", "visa", "other"].map((t) => ({ value: t, label: label(t) }))} />
              <Field label="Assigned to" name="assigned_to" options={asOptions(staff)} />
              <Field label="Task" name="title" required className="col-span-2" />
              <Field label="Vendor" name="vendor_id" options={asOptions(vendors)} className="col-span-2" />
              <div className="col-span-2"><Submit>Add task</Submit></div>
            </ActionForm>
          </Card>}
        </div>
      </div>
    </>
  );
}

function ViewSwitch({ day, view }: { day: string; view: "day" | "week" }) {
  const cls = (on: boolean) => `rounded-md px-3 py-1.5 text-sm font-semibold ${on ? "bg-neutral-950 text-white" : "text-neutral-600 hover:text-neutral-950"}`;
  return (
    <div className="flex items-center gap-1 rounded-lg border border-neutral-300 bg-white p-0.5" role="group" aria-label="View">
      <Link href={`?date=${day}`} aria-current={view === "week" ? "page" : undefined} className={cls(view === "week")}>Week</Link>
      <Link href={`?view=day&date=${day}`} aria-current={view === "day" ? "page" : undefined} className={cls(view === "day")}>Day</Link>
    </div>
  );
}

// Week view: Sunday to Saturday (the Qatar work week), with every task and
// every trip leaving or coming back. Click a day to open it.
async function Week({ user, day }: { user: Awaited<ReturnType<typeof requirePermission>>; day: string }) {
  const dow = new Date(day + "T00:00:00Z").getUTCDay();
  const start = shift(day, -dow);
  const end = shift(start, 6);
  const today = todayISO();
  const [ops, trips] = await Promise.all([
    query<{ id: string; op_date: string; op_time: string | null; title: string; status: string; staff: string | null; booking_id: string | null }>(
      `SELECT o.id, o.op_date::text, o.op_time::text, o.title, o.status, u.name AS staff, o.booking_id
         FROM ops.operations o LEFT JOIN auth.users u ON u.id = o.assigned_to
        WHERE o.op_date BETWEEN $1 AND $2 ORDER BY o.op_date, o.op_time NULLS LAST, o.id`, [start, end]),
    can(user, "bookings.view") ? query<{ id: string; name: string; destination: string; start_date: string; end_date: string | null; pax: number }>(
      `SELECT b.id, coalesce(b.traveller_name, c.name) AS name, b.destination, b.start_date::text, b.end_date::text, b.pax
         FROM ops.bookings b JOIN crm.customers c ON c.id = b.customer_id
        WHERE b.status <> 'cancelled' AND (b.start_date BETWEEN $1 AND $2 OR b.end_date BETWEEN $1 AND $2)`, [start, end]) : [],
  ]);
  const days = Array.from({ length: 7 }, (_, i) => shift(start, i));
  const fmt = (d: string, o: Intl.DateTimeFormatOptions) => new Date(d + "T00:00:00").toLocaleDateString("en-GB", o);
  return (
    <>
      <PageHeader title="Calendar" subtitle={`${fmt(start, { day: "numeric", month: "short" })} – ${fmt(end, { day: "numeric", month: "short", year: "numeric" })} · ${ops.length} task${ops.length === 1 ? "" : "s"} · ${trips.length} trip${trips.length === 1 ? "" : "s"} leaving or returning`} action={
        <div className="flex flex-wrap items-center gap-2">
          <ViewSwitch day={day} view="week" />
          <Link href={`?date=${shift(start, -7)}`} className="btn-outline" aria-label="Previous week">←</Link>
          <Link href={`?date=${shift(start, 7)}`} className="btn-outline" aria-label="Next week">→</Link>
          <Link href="?" className="btn-outline">This week</Link>
        </div>} />
      <div className="grid gap-3 lg:grid-cols-7">
        {days.map((d) => {
          const dayOps = ops.filter((o) => o.op_date === d);
          const out = trips.filter((t) => t.start_date === d);
          const back = trips.filter((t) => t.end_date === d);
          const isToday = d === today;
          return (
            <section key={d} aria-label={fmt(d, { weekday: "long", day: "numeric", month: "long" })}
              className={`card min-h-[8rem] p-3 lg:min-h-[22rem] ${isToday ? "!border-neutral-950 ring-1 ring-neutral-950" : ""}`}>
              <Link href={`?view=day&date=${d}`} className="mb-2 flex items-baseline justify-between hover:underline">
                <span className="text-xs font-semibold text-neutral-500">{fmt(d, { weekday: "short" })}</span>
                <span className={`text-lg font-bold ${isToday ? "" : d < today ? "text-neutral-400" : ""}`}>{fmt(d, { day: "numeric", month: "short" })}</span>
              </Link>
              {out.map((t) => (
                <Link key={`o${t.id}`} href={`/bookings/${t.id}`} className="mb-1.5 block rounded-md bg-neutral-950 px-2 py-1.5 text-xs text-white hover:bg-neutral-800">
                  <b>Leaves</b> · {t.name}<span className="block truncate text-neutral-300">{t.destination} · {t.pax} pax</span>
                </Link>))}
              {back.map((t) => (
                <Link key={`b${t.id}`} href={`/bookings/${t.id}`} className="mb-1.5 block rounded-md border border-neutral-950 px-2 py-1.5 text-xs hover:bg-neutral-50">
                  <b>Returns</b> · {t.name}<span className="block truncate text-neutral-500">{t.destination}</span>
                </Link>))}
              {dayOps.map((o) => (
                <Link key={o.id} href={o.booking_id ? `/bookings/${o.booking_id}?tab=tasks` : `?view=day&date=${d}`}
                  className={`mb-1 block rounded-md px-1.5 py-1 text-xs hover:bg-neutral-100 ${o.status === "done" ? "text-neutral-400 line-through" : ""}`}>
                  <b>{o.op_time ? time(o.op_time) : "—"}</b> {o.title}{o.staff ? <span className="text-neutral-500"> · {o.staff}</span> : null}
                </Link>))}
              {!out.length && !back.length && !dayOps.length && <p className="py-2 text-xs text-neutral-400">Nothing planned</p>}
            </section>
          );
        })}
      </div>
      {can(user, "operations.edit") && <p className="mt-4 text-sm text-neutral-500">To add a task, open a day, or a trip&apos;s Tasks tab.</p>}
    </>
  );
}
