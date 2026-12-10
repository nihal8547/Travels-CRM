import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission, can } from "@/lib/dal";
import { query, queryOne } from "@/lib/db";
import { date, money } from "@/lib/format";
import { ActionForm, Submit } from "@/components/action-form";
import { Field } from "@/components/field";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { Timeline } from "@/components/timeline";
import { updateCustomer } from "../actions";
import { DocumentList } from "@/components/documents";
import { VisaList } from "@/components/visa-list";

export default async function CustomerPage({ params }: PageProps<"/customers/[id]">) {
  const user = await requirePermission("customers.view");
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const [c, enquiries, bookings] = await Promise.all([
    queryOne<{ id: string; name: string; phone: string; email: string | null; nationality: string | null; passport_no: string | null; passport_expiry: string | null; notes: string | null }>(
      "SELECT id, name, phone, email, nationality, passport_no, passport_expiry::text, notes FROM crm.customers WHERE id = $1", [id]),
    query<{ id: string; destination: string; status: string; created_at: string }>(
      "SELECT id, destination, status, created_at::text FROM crm.enquiries WHERE customer_id = $1 ORDER BY created_at DESC LIMIT 50", [id]),
    query<{ id: string; destination: string; start_date: string; total_amount: string; status: string }>(
      "SELECT id, destination, start_date::text, total_amount, status FROM ops.bookings WHERE customer_id = $1 ORDER BY start_date DESC LIMIT 50", [id]),
  ]);
  if (!c) notFound();
  return (
    <>
      <PageHeader back={{ href: "/customers", label: "Customers" }} title={c.name} subtitle={c.phone} action={can(user, "enquiries.edit") ? <Link href="/enquiries/new" className="btn-outline">+ New lead</Link> : undefined} />
      <div className="grid gap-4 xl:grid-cols-[1.2fr_1fr]">
        <Card title="Profile">
          <ActionForm action={updateCustomer} className="grid grid-cols-2 gap-4">
            <input type="hidden" name="id" value={c.id} />
            <Field label="Name" name="name" required defaultValue={c.name} />
            <Field label="Phone" name="phone" required defaultValue={c.phone} />
            <Field label="Email" name="email" type="email" defaultValue={c.email} />
            <Field label="Nationality" name="nationality" defaultValue={c.nationality} />
            <Field label="Passport no." name="passport_no" defaultValue={c.passport_no} />
            <Field label="Passport expiry" name="passport_expiry" type="date" defaultValue={c.passport_expiry} />
            <Field label="Notes" name="notes" type="textarea" defaultValue={c.notes} className="col-span-2" />
            {can(user, "customers.edit") && <div className="col-span-2"><Submit variant="outline">Save profile</Submit></div>}
          </ActionForm>
        </Card>
        <div className="space-y-4">
          <Card title="Trips">
            {bookings.length === 0 ? <Empty>No bookings yet.</Empty> : bookings.map((b) => (
              <Link key={b.id} href={`/bookings/${b.id}`} className="flex items-center gap-3 border-b border-neutral-100 py-2.5 text-sm last:border-0 hover:bg-neutral-50">
                <span className="flex-1 font-medium">#{b.id} · {b.destination}</span>
                <span className="text-neutral-500">{date(b.start_date)}</span><span>{money(b.total_amount)}</span><Badge value={b.status} />
              </Link>))}
          </Card>
          <Card title="Leads">
            {enquiries.length === 0 ? <Empty>No enquiries.</Empty> : enquiries.map((e) => (
              <Link key={e.id} href={`/enquiries/${e.id}`} className="flex items-center gap-3 border-b border-neutral-100 py-2.5 text-sm last:border-0 hover:bg-neutral-50">
                <span className="flex-1 font-medium">{e.destination}</span><span className="text-neutral-500">{date(e.created_at)}</span><Badge value={e.status} />
              </Link>))}
          </Card>
          <Timeline target={{ customerId: Number(c.id) }} />
        </div>
        {can(user, "visas.view") && <VisaList user={user} customerId={Number(c.id)} />}
        {can(user, "documents.view") && <DocumentList user={user} customerId={Number(c.id)} title="Documents (passport, tickets…)" />}
      </div>
    </>
  );
}
