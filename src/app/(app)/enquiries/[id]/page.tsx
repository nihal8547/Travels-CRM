import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission, can } from "@/lib/dal";
import { query, queryOne } from "@/lib/db";
import { getPackages, getStaff, asOptions } from "@/lib/lookups";
import { date, money, label, todayISO } from "@/lib/format";
import { ActionForm, Submit } from "@/components/action-form";
import { Field } from "@/components/field";
import { Badge, Card, PageHeader } from "@/components/ui";
import { ContactButtons } from "@/components/contact";
import { Stepper } from "@/components/stepper";
import { Timeline } from "@/components/timeline";
import { addQuotation, markPaid, quickStatus, setQuotationStatus, updateEnquiry } from "../actions";

export default async function EnquiryPage({ params }: PageProps<"/enquiries/[id]">) {
  const user = await requirePermission("enquiries.view");
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();

  const [e, quotes, booking, staff, packages] = await Promise.all([
    queryOne<{ id: string; customer_id: string; name: string; phone: string; email: string | null; destination: string; travel_date: string | null; pax: number; budget: string | null; source: string; notes: string | null; status: string; assigned_to: string | null; follow_up_date: string | null; created_at: string; traveller_name: string | null }>(
      `SELECT e.id, e.customer_id, c.name, c.phone, c.email, e.destination, e.travel_date::text, e.pax, e.budget, e.source, e.notes,
              e.status, e.assigned_to, e.follow_up_date::text, e.created_at::text, e.traveller_name
         FROM crm.enquiries e JOIN crm.customers c ON c.id = e.customer_id WHERE e.id = $1`, [id]),
    query<{ id: string; title: string; amount: string; details: string | null; status: string; created_at: string }>(
      "SELECT id, title, amount, details, status, created_at::text FROM crm.quotations WHERE enquiry_id = $1 ORDER BY created_at DESC", [id]),
    queryOne<{ id: string }>("SELECT id FROM ops.bookings WHERE enquiry_id = $1", [id]),
    getStaff(),
    getPackages(),
  ]);
  if (!e) notFound();

  return (
    <>
      <PageHeader back={{ href: "/enquiries", label: "Leads" }}
        title={`${e.traveller_name ?? e.name} · ${e.destination}`}
        subtitle={`Lead #${e.id} · received ${date(e.created_at)} via ${label(e.source)}`}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <ContactButtons phone={e.phone} />
            <Badge value={e.status} />
            {e.status !== "booked" && can(user, "enquiries.edit") && (
              <form action={quickStatus} className="flex gap-1">
                <input type="hidden" name="id" value={e.id} />
                {e.status !== "confirmed" && e.status !== "cancelled" && <button name="status" value="confirmed" className="btn-outline !px-3 !py-1.5 text-xs">Mark confirmed</button>}
                {e.status !== "cancelled" && <button name="status" value="cancelled" className="btn-outline !px-3 !py-1.5 text-xs">Mark lost</button>}
                {e.status === "cancelled" && <button name="status" value="new" className="btn-outline !px-3 !py-1.5 text-xs">Reopen</button>}
              </form>
            )}
          </div>
        }
      />
      <Stepper steps={["New", "Contacted", "Confirmed", "Booked"]}
        current={{ new: 0, follow_up: 1, confirmed: 2, booked: 4 }[e.status] ?? 0}
        stopped={e.status === "cancelled" ? "Lost" : undefined} />
      <div className="grid gap-4 xl:grid-cols-[1fr_1.2fr]">
        <div className="space-y-4">
          <Card title="Details" action={<Link href={`/customers/${e.customer_id}`} className="text-xs font-semibold hover:underline">Customer profile →</Link>}>
            <dl className="grid grid-cols-2 gap-y-3 text-sm">
              {e.traveller_name && <><dt className="text-neutral-500">Traveller</dt><dd><b>{e.traveller_name}</b><div className="text-xs text-neutral-500">Uses the phone of customer {e.name}</div></dd></>}
              <dt className="text-neutral-500">Phone</dt><dd>{e.phone}</dd>
              <dt className="text-neutral-500">Email</dt><dd>{e.email ?? "-"}</dd>
              <dt className="text-neutral-500">Travel date</dt><dd>{date(e.travel_date)}</dd>
              <dt className="text-neutral-500">Travellers</dt><dd>{e.pax}</dd>
              <dt className="text-neutral-500">Budget</dt><dd>{e.budget ? money(e.budget) : "-"}</dd>
            </dl>
          </Card>
          <Timeline target={{ enquiryId: Number(e.id) }} />
          {e.status !== "booked" && can(user, "enquiries.edit") && (
            <Card title="Status and follow-up">
              <ActionForm action={updateEnquiry} className="grid grid-cols-2 gap-4">
                <input type="hidden" name="id" value={e.id} />
                <Field label="Status" name="status" required defaultValue={e.status} options={[
                  { value: "new", label: "New" }, { value: "follow_up", label: "Follow-up" }, { value: "confirmed", label: "Confirmed" },
                  { value: "cancelled", label: "Cancelled" }]} />
                <Field label="Follow-up date (sets Follow-up)" name="follow_up_date" type="date" defaultValue={e.follow_up_date} />
                <Field label="Assigned to" name="assigned_to" defaultValue={e.assigned_to} options={asOptions(staff)} className="col-span-2" />
                <Field label="What the customer wants" name="notes" type="textarea" defaultValue={e.notes} className="col-span-2" />
                <div className="col-span-2"><Submit variant="outline">Save changes</Submit></div>
              </ActionForm>
            </Card>
          )}
        </div>

        <div className="space-y-4">
          {booking ? (
            <Card title="Booked">
              <p className="text-sm">This enquiry was paid and turned into a booking. Its status now follows the booking.</p>
              <Link href={`/bookings/${booking.id}`} className="btn mt-3">Open booking #{booking.id}</Link>
            </Card>
          ) : e.status !== "cancelled" && can(user, "enquiries.pay") && (
            <Card title="Create booking">
              <p className="mb-4 text-sm text-neutral-500">Creates the booking and records the first payment, if any.</p>
              <ActionForm action={markPaid} className="grid grid-cols-2 gap-4">
                <input type="hidden" name="enquiry_id" value={e.id} />
                <Field label="Package (optional)" name="package_id" options={packages.map((p) => ({ value: p.id, label: `${p.name} · ${money(p.price)}` }))} className="col-span-2" />
                <Field label="Total trip price" name="total_amount" type="number" min={0} step="0.01" required />
                <Field label="Amount paid now (0 if paying later)" name="amount" type="number" min={0} step="0.01" required defaultValue={0} />
                <Field label="Payment method" name="method" required defaultValue="cash" options={[
                  { value: "cash", label: "Cash" }, { value: "card", label: "Card" }, { value: "bank_transfer", label: "Bank transfer" },
                  { value: "online", label: "Online" }, { value: "other", label: "Other" }]} />
                <Field label="Reference / receipt no." name="reference" />
                <Field label="Trip start date" name="start_date" type="date" required defaultValue={e.travel_date ?? todayISO()} />
                <Field label="Trip end date" name="end_date" type="date" />
                <div className="col-span-2"><Submit>Create booking</Submit></div>
              </ActionForm>
            </Card>
          )}

          {can(user, "quotations.view") && <details className="card p-5" open={quotes.length > 0}>
            <summary className="cursor-pointer text-[15px] font-semibold">Quotations <span className="text-xs font-normal text-neutral-500">(optional)</span></summary>
            <div className="mt-4 space-y-3">
              {quotes.map((q) => (
                <div key={q.id} className="flex items-center gap-3 rounded-lg border border-neutral-200 p-3 text-sm">
                  <div className="flex-1">
                    <p className="font-semibold">{q.title} · {money(q.amount)}</p>
                    {q.details && <p className="text-xs text-neutral-500">{q.details}</p>}
                  </div>
                  <Badge value={q.status} />
                  {can(user, "quotations.edit") && <form action={setQuotationStatus} className="flex gap-1">
                    <input type="hidden" name="id" value={q.id} />
                    {(["sent", "approved", "rejected"] as const).filter((s) => s !== q.status).map((s) => (
                      <button key={s} name="status" value={s} className="rounded border border-neutral-300 px-2 py-1 text-xs hover:bg-neutral-100">{label(s)}</button>
                    ))}
                  </form>}
                </div>
              ))}
              {can(user, "quotations.edit") && <ActionForm action={addQuotation} resetOnSuccess className="grid grid-cols-2 gap-3 border-t border-neutral-100 pt-3">
                <input type="hidden" name="enquiry_id" value={e.id} />
                <Field label="Title" name="title" id="q_title" required placeholder="e.g. Dubai 4 nights, 4 pax" />
                <Field label="Amount" name="amount" id="q_amount" type="number" min={0} step="0.01" required />
                <Field label="Details" name="details" id="q_details" type="textarea" rows={2} className="col-span-2" />
                <div className="col-span-2"><Submit variant="outline">Add quotation</Submit></div>
              </ActionForm>}
            </div>
          </details>}
        </div>
      </div>
    </>
  );
}
