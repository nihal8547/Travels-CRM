import Link from "next/link";
import { requirePermission } from "@/lib/dal";
import { query, queryOne } from "@/lib/db";
import { getStaff } from "@/lib/lookups";
import { Card, Empty, PageHeader } from "@/components/ui";
import { VisaForm } from "@/components/visa-form";
import { first } from "@/components/pager";

export default async function NewVisaPage({ searchParams }: PageProps<"/visas/new">) {
  const user = await requirePermission("visas.edit");
  const sp = await searchParams;
  const cid = first(sp.customer);
  const bid = first(sp.booking);
  const customer = cid && /^\d{1,15}$/.test(cid)
    ? await queryOne<{ id: string; name: string; phone: string }>("SELECT id, name, phone FROM crm.customers WHERE id = $1", [cid])
    : null;

  if (!customer) {
    // Step 1: pick the customer.
    const q = first(sp.q) ?? null;
    const found = q
      ? await query<{ id: string; name: string; phone: string }>(
          "SELECT id, name, phone FROM crm.customers WHERE name ILIKE '%' || $1 || '%' OR phone ILIKE '%' || $1 || '%' ORDER BY name LIMIT 20", [q])
      : [];
    return (
      <>
        <PageHeader back={{ href: "/visas", label: "Visas" }} title="New visa" subtitle="First, find the customer" />
        <Card>
          <form className="mb-4 flex gap-2">
            <input name="q" defaultValue={q ?? ""} placeholder="Customer name or phone" className="input max-w-sm" aria-label="Customer" autoFocus />
            <button className="btn-outline">Find</button>
          </form>
          {q && (found.length === 0 ? <Empty>No customer found. Add an enquiry first to create the customer.</Empty> : found.map((c) => (
            <Link key={c.id} href={`/visas/new?customer=${c.id}`} className="flex items-center gap-3 border-b border-neutral-100 py-2.5 text-sm last:border-0 hover:bg-neutral-50">
              <span className="flex-1 font-medium">{c.name}</span><span className="text-neutral-500">{c.phone}</span><span className="text-xs font-semibold">Select →</span>
            </Link>)))}
        </Card>
      </>
    );
  }

  const [bookings, staff] = await Promise.all([
    query<{ id: string; destination: string; start_date: string }>(
      "SELECT id, destination, start_date::text FROM ops.bookings WHERE customer_id = $1 ORDER BY start_date DESC LIMIT 50", [customer.id]),
    getStaff(),
  ]);
  const booking = bookings.find((b) => b.id === bid);
  return (
    <>
      <PageHeader back={{ href: "/visas", label: "Visas" }} title="New visa" subtitle={`${customer.name} · ${customer.phone}`} />
      <Card>
        <VisaForm canEdit staff={staff} bookings={bookings} visa={{
          customer_id: customer.id, booking_id: booking?.id ?? null, traveller: customer.name, country: booking?.destination ?? "",
          visa_type: "tourist", status: "documents_pending", applied_on: null, decision_on: null, visa_no: null, valid_from: null,
          valid_until: null, fee: null, notes: null, assigned_to: String(user.id),
        }} />
      </Card>
    </>
  );
}
