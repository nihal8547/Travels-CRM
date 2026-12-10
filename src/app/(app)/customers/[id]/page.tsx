import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission, can } from "@/lib/dal";
import { query, queryOne } from "@/lib/db";
import { date, money, todayISO } from "@/lib/format";
import { ActionForm, Submit } from "@/components/action-form";
import { Field } from "@/components/field";
import { Badge, Card, Empty, PageHeader, Stat, Warning } from "@/components/ui";
import { ContactButtons } from "@/components/contact";
import { Timeline } from "@/components/timeline";
import { updateCustomer } from "../actions";
import { DocumentList } from "@/components/documents";
import { VisaList } from "@/components/visa-list";

export default async function CustomerPage({ params }: PageProps<"/customers/[id]">) {
  const user = await requirePermission("customers.view");
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const seeTrips = can(user, "bookings.view");
  const [c, enquiries, bookings, totals] = await Promise.all([
    queryOne<{ id: string; name: string; phone: string; email: string | null; nationality: string | null; passport_no: string | null; passport_expiry: string | null; notes: string | null; created_at: string }>(
      "SELECT id, name, phone, email, nationality, passport_no, passport_expiry::text, notes, created_at::text FROM crm.customers WHERE id = $1", [id]),
    can(user, "enquiries.view") ? query<{ id: string; destination: string; status: string; created_at: string; travel_date: string | null }>(
      "SELECT id, destination, status, created_at::text, travel_date::text FROM crm.enquiries WHERE customer_id = $1 AND status <> 'booked' ORDER BY created_at DESC LIMIT 50", [id]) : [],
    seeTrips ? query<{ id: string; destination: string; start_date: string; total_amount: string; status: string; balance: string; traveller_name: string | null }>(
      `SELECT b.id, b.destination, b.start_date::text, b.total_amount, b.status, m.balance, b.traveller_name
         FROM ops.bookings b JOIN ops.booking_money m ON m.id = b.id WHERE b.customer_id = $1 ORDER BY b.start_date DESC LIMIT 50`, [id]) : [],
    seeTrips ? queryOne<{ trips: number; spent: string; owes: string; last_trip: string | null; next_trip: string | null }>(
      `SELECT count(*) FILTER (WHERE m.status <> 'cancelled')::int AS trips, coalesce(sum(m.paid), 0) AS spent, coalesce(sum(m.balance), 0) AS owes,
              max(m.start_date) FILTER (WHERE m.start_date < current_date AND m.status <> 'cancelled')::text AS last_trip,
              min(m.start_date) FILTER (WHERE m.start_date >= current_date AND m.status <> 'cancelled')::text AS next_trip
         FROM ops.booking_money m WHERE m.customer_id = $1`, [id]) : null,
  ]);
  if (!c) notFound();
  const today = todayISO();
  const passportSoon = c.passport_expiry && c.passport_expiry <= new Date(Date.parse(today) + 183 * 86400000).toISOString().slice(0, 10);
  const edit = can(user, "customers.edit");
  return (
    <>
      <PageHeader back={{ href: "/customers", label: "Customers" }} title={c.name}
        subtitle={[c.phone, c.email, c.nationality, `customer since ${date(c.created_at)}`].filter(Boolean).join(" · ")}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <ContactButtons phone={c.phone} />
            {can(user, "enquiries.edit") && <Link href={`/enquiries/new?customer=${c.id}`} className="btn !px-3 !py-1.5 text-xs">+ New lead</Link>}
          </div>} />

      {passportSoon && (
        <Warning><b>Passport {c.passport_expiry! < today ? "expired" : "expires"} {date(c.passport_expiry)}.</b> Most countries need 6 months left. Ask for a renewed passport before booking.</Warning>
      )}

      {totals && (
        <div className="mb-4 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <Stat label="Trips" value={totals.trips} note={totals.next_trip ? `next on ${date(totals.next_trip)}` : totals.last_trip ? `last on ${date(totals.last_trip)}` : "none yet"} />
          <Stat label="Total paid" value={money(totals.spent)} note="all trips, after refunds" />
          <Stat label="Still owes" value={money(totals.owes)} note={Number(totals.owes) > 0 ? "see trips below" : "nothing due"} />
          <Stat label="Open leads" value={enquiries.filter((e) => ["new", "follow_up", "confirmed"].includes(e.status)).length} note="not booked yet" />
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-[1.3fr_1fr]">
        <div className="space-y-4">
          {seeTrips && (
            <Card title="Trips">
              {bookings.length === 0 ? <Empty>No trips yet.</Empty> : bookings.map((b) => (
                <Link key={b.id} href={`/bookings/${b.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-neutral-100 py-2.5 text-sm first:border-0 hover:bg-neutral-50">
                  <span className="min-w-0 flex-1 font-medium">#{b.id} · {b.destination}{b.traveller_name ? <span className="text-neutral-500"> · {b.traveller_name}</span> : null}</span>
                  <span className="text-neutral-500">{date(b.start_date)}</span>
                  <span>{money(b.total_amount)}</span>
                  {Number(b.balance) > 0 && <span className="rounded-full border border-neutral-950 px-2 text-[11px] font-semibold">owes {money(b.balance)}</span>}
                  <Badge value={b.status} />
                </Link>))}
            </Card>
          )}
          {can(user, "enquiries.view") && (
            <Card title="Leads">
              {enquiries.length === 0 ? <Empty>No open or lost leads.</Empty> : enquiries.map((e) => (
                <Link key={e.id} href={`/enquiries/${e.id}`} className="flex items-center gap-3 border-t border-neutral-100 py-2.5 text-sm first:border-0 hover:bg-neutral-50">
                  <span className="min-w-0 flex-1 font-medium">{e.destination}</span><span className="text-neutral-500">{e.travel_date ? `travel ${date(e.travel_date)}` : `asked ${date(e.created_at)}`}</span><Badge value={e.status} />
                </Link>))}
            </Card>
          )}
          <Timeline target={{ customerId: Number(c.id) }} />
        </div>
        <div className="space-y-4">
          <Card title="Profile">
            <dl className="grid grid-cols-[8rem_1fr] gap-y-2 text-sm">
              <dt className="text-neutral-500">Phone</dt><dd>{c.phone}</dd>
              <dt className="text-neutral-500">Email</dt><dd className="break-all">{c.email ?? "-"}</dd>
              <dt className="text-neutral-500">Nationality</dt><dd>{c.nationality ?? "-"}</dd>
              <dt className="text-neutral-500">Passport</dt><dd>{[c.passport_no, c.passport_expiry ? `expires ${date(c.passport_expiry)}` : null].filter(Boolean).join(" · ") || "-"}</dd>
              {c.notes && <><dt className="text-neutral-500">Notes</dt><dd className="whitespace-pre-line">{c.notes}</dd></>}
            </dl>
            {edit && (
              <details className="mt-4 border-t border-neutral-100 pt-3">
                <summary className="cursor-pointer text-sm font-semibold">Edit profile</summary>
                <ActionForm action={updateCustomer} className="mt-3 grid grid-cols-2 gap-4">
                  <input type="hidden" name="id" value={c.id} />
                  <Field label="Name" name="name" required defaultValue={c.name} />
                  <Field label="Phone" name="phone" required defaultValue={c.phone} />
                  <Field label="Email" name="email" type="email" defaultValue={c.email} />
                  <Field label="Nationality" name="nationality" defaultValue={c.nationality} />
                  <Field label="Passport no." name="passport_no" defaultValue={c.passport_no} />
                  <Field label="Passport expiry" name="passport_expiry" type="date" defaultValue={c.passport_expiry} />
                  <Field label="Notes" name="notes" type="textarea" defaultValue={c.notes} className="col-span-2" />
                  <div className="col-span-2"><Submit variant="outline">Save profile</Submit></div>
                </ActionForm>
              </details>
            )}
          </Card>
          {can(user, "visas.view") && <VisaList user={user} customerId={Number(c.id)} />}
          {can(user, "documents.view") && <DocumentList user={user} customerId={Number(c.id)} title="Documents (passport, tickets…)" />}
        </div>
      </div>
    </>
  );
}
