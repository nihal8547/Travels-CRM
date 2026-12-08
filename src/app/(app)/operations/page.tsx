import Link from "next/link";
import { requirePermission, can } from "@/lib/dal";
import { query } from "@/lib/db";
import { getStaff, getVendors, asOptions } from "@/lib/lookups";
import { date, label, time, todayISO } from "@/lib/format";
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
      <PageHeader title="Daily operations" subtitle={date(day)} action={
        <div className="flex items-center gap-2">
          <Link href={`?date=${shift(day, -1)}`} className="btn-outline">←</Link>
          <form><input type="date" name="date" defaultValue={day} className="input" /></form>
          <Link href={`?date=${shift(day, 1)}`} className="btn-outline">→</Link>
          <Link href="?" className="btn-outline">Today</Link>
        </div>} />
      <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
        <Card title={`Tasks (${ops.filter((o) => o.status === "done").length}/${ops.length} done)`}>
          {ops.length === 0 ? <Empty>No tasks for this day.</Empty> : ops.map((o) => (
            <div key={o.id} className="flex items-center gap-3 border-b border-neutral-100 py-3 text-sm last:border-0">
              <span className="w-12 font-bold">{time(o.op_time)}</span>
              <span className={`h-2 w-2 rounded-full ${o.status === "done" ? "bg-neutral-300" : "bg-neutral-950"}`} />
              <div className={`flex-1 ${o.status === "done" ? "text-neutral-400 line-through" : ""}`}>
                <p>{label(o.type)} · {o.title}</p>
                <p className="text-xs text-neutral-500">{[o.customer, o.vendor].filter(Boolean).join(" · ")}{o.booking_id && <> · <Link href={`/bookings/${o.booking_id}`} className="hover:underline">Booking #{o.booking_id}</Link></>}</p>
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
