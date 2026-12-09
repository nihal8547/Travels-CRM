import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission, can } from "@/lib/dal";
import { query, queryOne } from "@/lib/db";
import { getStaff } from "@/lib/lookups";
import { label } from "@/lib/format";
import { Badge, Card, PageHeader } from "@/components/ui";
import { VisaForm, type VisaRow } from "@/components/visa-form";
import { DocumentList } from "@/components/documents";

export default async function VisaPage({ params }: PageProps<"/visas/[id]">) {
  const user = await requirePermission("visas.view");
  const { id } = await params;
  if (!/^\d{1,15}$/.test(id)) notFound();
  const v = await queryOne<VisaRow & { id: string; name: string; phone: string }>(
    `SELECT v.id, v.customer_id, v.booking_id, v.traveller, v.country, v.visa_type, v.status, v.applied_on::text, v.decision_on::text,
            v.visa_no, v.valid_from::text, v.valid_until::text, v.fee, v.notes, v.assigned_to, c.name, c.phone
       FROM crm.visas v JOIN crm.customers c ON c.id = v.customer_id WHERE v.id = $1`, [id]);
  if (!v) notFound();
  const [bookings, staff] = await Promise.all([
    query<{ id: string; destination: string; start_date: string }>(
      "SELECT id, destination, start_date::text FROM ops.bookings WHERE customer_id = $1 ORDER BY start_date DESC LIMIT 50", [v.customer_id]),
    getStaff(),
  ]);
  return (
    <>
      <PageHeader back={{ href: "/visas", label: "Visas" }} title={`${v.country} ${label(v.visa_type)} visa · ${v.traveller}`}
        subtitle={`${v.name} · ${v.phone}`}
        action={<div className="flex items-center gap-3"><Badge value={v.status} /><Link href={`/customers/${v.customer_id}`} className="btn-outline">Customer</Link></div>} />
      <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
        <Card title="Visa details">
          <VisaForm visa={v} bookings={bookings} staff={staff} canEdit={can(user, "visas.edit")} />
        </Card>
        {can(user, "documents.view") && (
          <DocumentList user={user} customerId={Number(v.customer_id)} bookingId={v.booking_id ? Number(v.booking_id) : null} title="Customer documents" />
        )}
      </div>
    </>
  );
}
