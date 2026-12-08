import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission, can } from "@/lib/dal";
import { query, queryOne } from "@/lib/db";
import { getStaff, getVendors, asOptions } from "@/lib/lookups";
import { date, money, label, time } from "@/lib/format";
import { ActionForm, Submit } from "@/components/action-form";
import { Field } from "@/components/field";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { addOperation, addPayment, sendInvoice, setBookingStatus, toggleOperation } from "../actions";
import { addExpense, deleteExpense, toggleExpensePaid } from "../../expenses/actions";
import { EXPENSE_CATEGORIES } from "@/lib/services/expenses";
import { DocumentList } from "@/components/documents";
import { VisaList } from "@/components/visa-list";

export default async function BookingPage({ params }: PageProps<"/bookings/[id]">) {
  const user = await requirePermission("bookings.view");
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const [b, payments, ops, staff, vendors] = await Promise.all([
    queryOne<{ id: string; customer_id: string; enquiry_id: string | null; name: string; phone: string; destination: string; start_date: string; end_date: string | null; pax: number; total_amount: string; status: string; package: string | null }>(
      `SELECT b.id, b.customer_id, b.enquiry_id, c.name, c.phone, b.destination, b.start_date::text, b.end_date::text, b.pax, b.total_amount, b.status, p.name AS package
         FROM ops.bookings b JOIN crm.customers c ON c.id = b.customer_id LEFT JOIN ops.packages p ON p.id = b.package_id WHERE b.id = $1`, [id]),
    query<{ id: string; amount: string; method: string; reference: string | null; paid_at: string; staff: string | null }>(
      `SELECT p.id, p.amount, p.method, p.reference, p.paid_at::text, u.name AS staff
         FROM finance.payments p LEFT JOIN auth.users u ON u.id = p.received_by WHERE p.booking_id = $1 ORDER BY p.paid_at`, [id]),
    query<{ id: string; op_date: string; op_time: string | null; type: string; title: string; status: string; staff: string | null; vendor: string | null }>(
      `SELECT o.id, o.op_date::text, o.op_time::text, o.type, o.title, o.status, u.name AS staff, v.name AS vendor
         FROM ops.operations o LEFT JOIN auth.users u ON u.id = o.assigned_to LEFT JOIN ops.vendors v ON v.id = o.vendor_id
        WHERE o.booking_id = $1 ORDER BY o.op_date, o.op_time NULLS LAST`, [id]),
    getStaff(),
    getVendors(),
  ]);
  if (!b) notFound();
  const expenses = can(user, "expenses.view")
    ? await query<{ id: string; category: string; description: string | null; amount: string; paid: boolean; paid_on: string | null; vendor: string | null }>(
        `SELECT e.id, e.category, e.description, e.amount, e.paid, e.paid_on::text, v.name AS vendor
           FROM finance.expenses e LEFT JOIN ops.vendors v ON v.id = e.vendor_id WHERE e.booking_id = $1 ORDER BY e.created_at`, [id])
    : [];
  const cost = expenses.reduce((s, e) => s + Number(e.amount), 0);
  const profit = Number(b.total_amount) - cost;
  const paid = payments.reduce((s, p) => s + Number(p.amount), 0);
  const balance = Number(b.total_amount) - paid;

  return (
    <>
      <PageHeader title={`Booking #${b.id} · ${b.destination}`} subtitle={`${b.name} · ${b.phone}`} action={
        <div className="flex flex-wrap items-center gap-2">
          {can(user, "documents.view") && <>
            <a href={`/files/invoice/${b.id}`} className="btn-outline !px-3 !py-1.5 text-xs">⇩ Invoice PDF</a>
            <a href={`/files/voucher/${b.id}`} className="btn-outline !px-3 !py-1.5 text-xs">⇩ Voucher PDF</a>
          </>}
          {can(user, "bookings.edit") && can(user, "documents.view") && (
            <ActionForm action={sendInvoice} className="flex items-center gap-2">
              <input type="hidden" name="booking_id" value={b.id} />
              <Submit variant="outline">Send invoice on WhatsApp</Submit>
            </ActionForm>)}
          <Badge value={b.status} />
          {can(user, "bookings.edit") && <form action={setBookingStatus} className="flex gap-1">
            <input type="hidden" name="id" value={b.id} />
            {(["confirmed", "completed", "cancelled"] as const).filter((s) => s !== b.status).map((s) => (
              <button key={s} name="status" value={s} className="btn-outline !px-3 !py-1.5 text-xs">Mark {s}</button>))}
          </form>}
        </div>} />
      <div className="mb-4 grid grid-cols-2 gap-4 xl:grid-cols-4">
        <div className="card p-5"><p className="text-sm text-neutral-500">Total</p><p className="mt-1 text-2xl font-bold">{money(b.total_amount)}</p></div>
        <div className="card p-5"><p className="text-sm text-neutral-500">Paid</p><p className="mt-1 text-2xl font-bold">{money(paid)}</p></div>
        <div className={`card p-5 ${balance > 0 ? "!border-neutral-950" : ""}`}><p className="text-sm text-neutral-500">Balance</p><p className="mt-1 text-2xl font-bold">{money(balance)}</p></div>
        <div className="card p-5"><p className="text-sm text-neutral-500">Trip</p><p className="mt-1 text-sm font-semibold">{date(b.start_date)}{b.end_date ? ` – ${date(b.end_date)}` : ""}</p><p className="text-xs text-neutral-500">{b.pax} pax{b.package ? ` · ${b.package}` : ""}</p></div>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Payments" action={<span className="text-xs text-neutral-500"><Link className="hover:underline" href={`/customers/${b.customer_id}`}>Customer</Link>{b.enquiry_id && <> · <Link className="hover:underline" href={`/enquiries/${b.enquiry_id}`}>Enquiry</Link></>}</span>}>
          {payments.length === 0 ? <Empty>No payments yet.</Empty> : (
            <table className="mb-4 w-full"><tbody>{payments.map((p) => (
              <tr key={p.id}><td className="td">{date(p.paid_at)}</td><td className="td">{label(p.method)}{p.reference ? ` · ${p.reference}` : ""}</td><td className="td text-neutral-500">{p.staff ?? ""}</td><td className="td text-right font-semibold">{money(p.amount)}</td></tr>))}
            </tbody></table>)}
          {balance > 0 && b.status !== "cancelled" && can(user, "payments.record") && (
            <ActionForm action={addPayment} resetOnSuccess className="grid grid-cols-3 gap-3 border-t border-neutral-100 pt-4">
              <input type="hidden" name="booking_id" value={b.id} />
              <Field label="Amount" name="amount" type="number" min={0.01} step="0.01" required defaultValue={balance.toFixed(2)} />
              <Field label="Method" name="method" required defaultValue="cash" options={[
                { value: "cash", label: "Cash" }, { value: "card", label: "Card" }, { value: "bank_transfer", label: "Bank transfer" }, { value: "online", label: "Online" }, { value: "other", label: "Other" }]} />
              <Field label="Reference" name="reference" />
              <div className="col-span-3"><Submit>Record payment</Submit></div>
            </ActionForm>)}
        </Card>
        <Card title="Operations for this trip">
          {ops.length === 0 ? <Empty>No tasks yet.</Empty> : ops.map((o) => (
            <div key={o.id} className="flex items-center gap-3 border-b border-neutral-100 py-2.5 text-sm">
              <span className="w-28 text-neutral-500">{date(o.op_date)} {time(o.op_time)}</span>
              <span className={`flex-1 ${o.status === "done" ? "text-neutral-400 line-through" : ""}`}>{label(o.type)} · {o.title}{o.vendor ? ` · ${o.vendor}` : ""}</span>
              <span className="text-xs text-neutral-500">{o.staff ?? ""}</span>
              {can(user, "operations.edit") && <form action={toggleOperation}><input type="hidden" name="id" value={o.id} /><button className="rounded border border-neutral-300 px-2 py-1 text-xs hover:bg-neutral-100">{o.status === "done" ? "Undo" : "Done"}</button></form>}
            </div>))}
          {can(user, "operations.edit") && <ActionForm action={addOperation} resetOnSuccess className="mt-4 grid grid-cols-3 gap-3">
            <input type="hidden" name="booking_id" value={b.id} />
            <Field label="Date" name="op_date" type="date" required defaultValue={b.start_date} />
            <Field label="Time" name="op_time" type="time" />
            <Field label="Type" name="type" required defaultValue="pickup" options={["pickup", "departure", "arrival", "hotel", "visa", "other"].map((t) => ({ value: t, label: label(t) }))} />
            <Field label="Task" name="title" required className="col-span-3" placeholder="e.g. Airport pickup, 2 pax" />
            <Field label="Vendor" name="vendor_id" options={asOptions(vendors)} />
            <Field label="Assigned to" name="assigned_to" options={asOptions(staff)} />
            <div className="flex items-end"><Submit variant="outline">Add task</Submit></div>
          </ActionForm>}
        </Card>
        {can(user, "expenses.view") && (
          <Card title="Costs and profit" action={<span className="text-sm">Profit <b>{money(profit)}</b>{Number(b.total_amount) > 0 && <span className="text-neutral-500"> · {Math.round((profit / Number(b.total_amount)) * 100)}%</span>}</span>}>
            {expenses.length === 0 ? <Empty>No costs added yet.</Empty> : (
              <table className="mb-2 w-full"><tbody>{expenses.map((e) => (
                <tr key={e.id}>
                  <td className="td">{label(e.category)}{e.vendor ? ` · ${e.vendor}` : ""}{e.description ? <div className="text-xs text-neutral-500">{e.description}</div> : null}</td>
                  <td className="td text-xs">{e.paid ? `Paid ${date(e.paid_on)}` : <b>Not paid</b>}</td>
                  <td className="td text-right font-semibold">{money(e.amount)}</td>
                  {can(user, "expenses.edit") && <td className="td text-right whitespace-nowrap">
                    <form action={toggleExpensePaid} className="inline"><input type="hidden" name="id" value={e.id} /><button className="rounded border border-neutral-300 px-2 py-1 text-xs hover:bg-neutral-100">{e.paid ? "Unpaid" : "Paid"}</button></form>{" "}
                    <form action={deleteExpense} className="inline"><input type="hidden" name="id" value={e.id} /><button className="rounded border border-neutral-300 px-2 py-1 text-xs hover:bg-neutral-100" aria-label="Remove cost">✕</button></form>
                  </td>}
                </tr>))}
                <tr><td className="td font-semibold">Total cost</td><td className="td" /><td className="td text-right font-bold">{money(cost)}</td>{can(user, "expenses.edit") && <td className="td" />}</tr>
              </tbody></table>)}
            {can(user, "expenses.edit") && (
              <ActionForm action={addExpense} resetOnSuccess className="mt-3 grid grid-cols-3 gap-3 border-t border-neutral-100 pt-4">
                <input type="hidden" name="booking_id" value={b.id} />
                <Field label="Cost type" name="category" id="exp_category" required defaultValue="hotel" options={EXPENSE_CATEGORIES.map((c) => ({ value: c, label: label(c) }))} />
                <Field label="Vendor" name="vendor_id" id="exp_vendor" options={asOptions(vendors)} />
                <Field label="Amount" name="amount" id="exp_amount" type="number" min={0.01} step="0.01" required />
                <Field label="Description" name="description" id="exp_description" className="col-span-2" placeholder="e.g. 3 nights, 2 rooms" />
                <div className="flex items-end gap-3 text-sm"><label className="flex items-center gap-2"><input type="checkbox" name="paid" /> Paid</label><Submit variant="outline">Add cost</Submit></div>
              </ActionForm>)}
          </Card>
        )}
        {can(user, "visas.view") && <VisaList user={user} customerId={Number(b.customer_id)} bookingId={Number(b.id)} />}
        {can(user, "documents.view") && <DocumentList user={user} customerId={Number(b.customer_id)} bookingId={Number(b.id)} title="Documents for this trip" bookingOnly />}
      </div>
    </>
  );
}
