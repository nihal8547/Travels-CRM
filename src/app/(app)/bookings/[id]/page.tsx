import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission, can } from "@/lib/dal";
import { query, queryOne } from "@/lib/db";
import { getStaff, getVendors, asOptions } from "@/lib/lookups";
import { date, money, label, time } from "@/lib/format";
import { ActionForm, Submit } from "@/components/action-form";
import { Field } from "@/components/field";
import { Badge, Card, Empty, PageHeader, Tip, Warning } from "@/components/ui";
import { Timeline } from "@/components/timeline";
import { addOperation, addPayment, addRefund, sendInvoice, cancelBooking, setBookingStatus, toggleOperation, updateBooking, voidPayment } from "../actions";
import { addExpense, deleteExpense, toggleExpensePaid, updateExpense } from "../../(money)/expenses/actions";
import { CURRENCIES, EXPENSE_CATEGORIES } from "@/lib/services/expenses";
import { METHODS } from "@/lib/services/enquiries";
import { DocumentList } from "@/components/documents";
import { VisaList } from "@/components/visa-list";

const small = "rounded border border-neutral-300 px-2 py-1 text-xs hover:bg-neutral-100";
const methodOptions = METHODS.map((m) => ({ value: m, label: label(m) }));

export default async function BookingPage({ params }: PageProps<"/bookings/[id]">) {
  const user = await requirePermission("bookings.view");
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const manage = can(user, "bookings.manage");
  const [b, payments, ops, staff, vendors] = await Promise.all([
    queryOne<{ id: string; customer_id: string; enquiry_id: string | null; name: string; phone: string; traveller_name: string | null; destination: string; start_date: string; end_date: string | null; pax: number; total_amount: string; status: string; package: string | null; notes: string | null; invoice_date: string | null; cancel_reason: string | null; cancelled_at: string | null;
      paid: string; refunded: string; cost: string; cost_items: number; sale: string; profit: string; balance: string }>(
      `SELECT b.id, b.customer_id, b.enquiry_id, c.name, c.phone, b.traveller_name, b.destination, b.start_date::text, b.end_date::text, b.pax, b.total_amount, b.status,
              p.name AS package, b.notes, b.invoice_date::text, b.cancel_reason, b.cancelled_at::text,
              m.paid, m.refunded, m.cost, m.cost_items, m.sale, m.profit, m.balance
         FROM ops.bookings b JOIN ops.booking_money m ON m.id = b.id JOIN crm.customers c ON c.id = b.customer_id
         LEFT JOIN ops.packages p ON p.id = b.package_id WHERE b.id = $1`, [id]),
    query<{ id: string; kind: string; amount: string; method: string; reference: string | null; paid_at: string; staff: string | null; voided_at: string | null; void_reason: string | null }>(
      `SELECT p.id, p.kind, p.amount, p.method, p.reference, p.paid_at::text, u.name AS staff, p.voided_at::text, p.void_reason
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
    ? await query<{ id: string; category: string; description: string | null; amount: string; paid: boolean; paid_on: string | null; vendor: string | null; vendor_id: string | null; currency: string | null; orig_amount: string | null; fx_rate: string | null }>(
        `SELECT e.id, e.category, e.description, e.amount, e.paid, e.paid_on::text, v.name AS vendor, e.vendor_id, e.currency, e.orig_amount, e.fx_rate
           FROM finance.expenses e LEFT JOIN ops.vendors v ON v.id = e.vendor_id WHERE e.booking_id = $1 ORDER BY e.created_at`, [id])
    : [];
  const cancelled = b.status === "cancelled";
  const paid = Number(b.paid);
  const balance = Number(b.balance);
  const sale = Number(b.sale);
  const profit = Number(b.profit);
  const vendorOptions = asOptions(vendors);

  return (
    <>
      <PageHeader back={{ href: "/bookings", label: "Trips" }} title={`Trip #${b.id} · ${b.destination}`} subtitle={`${b.traveller_name ? `${b.traveller_name} · contact ${b.name}` : b.name} · ${b.phone}`} action={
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
          {can(user, "bookings.edit") && (!cancelled || manage) && <form action={setBookingStatus} className="flex gap-1">
            <input type="hidden" name="id" value={b.id} />
            {b.status === "confirmed" && <button name="status" value="completed" className="btn-outline !px-3 !py-1.5 text-xs">Mark completed</button>}
            {b.status !== "confirmed" && <button name="status" value="confirmed" className="btn-outline !px-3 !py-1.5 text-xs">{cancelled ? "Reopen booking" : "Back to confirmed"}</button>}
          </form>}
        </div>} />

      {cancelled && (
        <Warning>
          <b>Cancelled</b>{b.cancelled_at ? ` on ${date(b.cancelled_at)}` : ""}{b.cancel_reason ? `: ${b.cancel_reason}` : ""}.{" "}
          The customer paid {money(Number(b.paid) + Number(b.refunded))}, we refunded {money(b.refunded)}, and we kept <b>{money(b.paid)}</b>.
          {can(user, "expenses.view") && <> Vendor costs on this booking ({money(b.cost)}) still count as a loss. Remove any cost the vendor gives back.</>}
        </Warning>
      )}
      {!cancelled && can(user, "expenses.view") && b.cost_items === 0 && (
        <Warning><b>No vendor costs entered yet.</b> Until the hotel, flight and other costs are added, this trip shows 100% profit in the reports. Add them under Costs and profit.</Warning>
      )}

      <div className="mb-4 grid grid-cols-2 gap-4 xl:grid-cols-4">
        <div className="card p-5"><p className="text-sm text-neutral-500">{cancelled ? "Price (cancelled)" : "Trip price"}</p><p className={`mt-1 text-2xl font-bold ${cancelled ? "text-neutral-400 line-through" : ""}`}>{money(b.total_amount)}</p></div>
        <div className="card p-5"><p className="text-sm text-neutral-500">Paid</p><p className="mt-1 text-2xl font-bold">{money(paid)}</p>{Number(b.refunded) > 0 && <p className="text-xs text-neutral-500">after {money(b.refunded)} refunded</p>}</div>
        <div className={`card p-5 ${balance > 0 ? "!border-neutral-950" : ""}`}><p className="text-sm text-neutral-500">Customer still owes</p><p className="mt-1 text-2xl font-bold">{money(balance)}</p></div>
        <div className="card p-5"><p className="text-sm text-neutral-500">Trip</p><p className="mt-1 text-sm font-semibold">{date(b.start_date)}{b.end_date ? ` – ${date(b.end_date)}` : ""}</p><p className="text-xs text-neutral-500">{b.pax} pax{b.package ? ` · ${b.package}` : ""}</p></div>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Payments and refunds" action={<span className="text-xs text-neutral-500"><Link className="hover:underline" href={`/customers/${b.customer_id}`}>Customer</Link>{b.enquiry_id && <> · <Link className="hover:underline" href={`/enquiries/${b.enquiry_id}`}>Enquiry</Link></>}</span>}>
          {payments.length === 0 ? <Empty>No payments yet.</Empty> : (
            <table className="mb-4 w-full"><tbody>{payments.map((p) => {
              const voided = !!p.voided_at;
              return (
                <tr key={p.id} className={voided ? "text-neutral-400" : ""}>
                  <td className="td">{date(p.paid_at)}{p.kind === "refund" && <div className="text-xs font-bold">Refund</div>}</td>
                  <td className="td">{label(p.method)}{p.reference ? ` · ${p.reference}` : ""}{voided && <div className="text-xs">Voided: {p.void_reason}</div>}</td>
                  <td className="td text-neutral-500">{p.staff ?? ""}</td>
                  <td className={`td text-right font-semibold ${voided ? "line-through" : ""}`}>{p.kind === "refund" ? `− ${money(p.amount)}` : money(p.amount)}</td>
                  <td className="td whitespace-nowrap text-right">
                    {!voided && can(user, "documents.view") && <a href={`/files/receipt/${p.id}`} className={small} title="Receipt PDF">⇩ Receipt</a>}
                    {!voided && manage && (
                      <details className="relative inline-block text-left">
                        <summary className={`${small} ml-1 cursor-pointer list-none`}>Void</summary>
                        <div className="absolute right-0 z-10 mt-1 w-64 rounded-lg border border-neutral-300 bg-white p-3 shadow-lg">
                          <ActionForm action={voidPayment} className="space-y-2">
                            <input type="hidden" name="payment_id" value={p.id} />
                            <p className="text-xs text-neutral-600">Use this only for a wrong entry. It stays visible, struck through, with your reason.</p>
                            <Field label="Reason" name="void_reason" id={`void_${p.id}`} required placeholder="e.g. typed 5000 instead of 500" />
                            <Submit variant="outline">Void this entry</Submit>
                          </ActionForm>
                        </div>
                      </details>)}
                  </td>
                </tr>);
            })}</tbody></table>)}
          {balance > 0 && !cancelled && can(user, "payments.record") && (
            <ActionForm action={addPayment} resetOnSuccess className="grid grid-cols-3 gap-3 border-t border-neutral-100 pt-4">
              <input type="hidden" name="booking_id" value={b.id} />
              <Field label="Amount" name="amount" type="number" min={0.01} step="0.01" required defaultValue={balance.toFixed(2)} />
              <Field label="Method" name="method" required defaultValue="cash" options={methodOptions} />
              <Field label="Reference" name="reference" />
              <div className="col-span-3"><Submit>Record payment</Submit></div>
            </ActionForm>)}
          {manage && paid > 0 && (
            <details className="mt-4 border-t border-neutral-100 pt-3">
              <summary className="cursor-pointer text-sm font-semibold">Give money back (refund)</summary>
              <ActionForm action={addRefund} resetOnSuccess className="mt-3 grid grid-cols-3 gap-3">
                <input type="hidden" name="booking_id" value={b.id} />
                <Field label="Refund amount" name="refund_amount" id="r_amount" type="number" min={0.01} step="0.01" required />
                <Field label="Paid back by" name="refund_method" id="r_method" required defaultValue="cash" options={methodOptions} />
                <Field label="Reference" name="refund_reference" id="r_reference" />
                <div className="col-span-3"><Submit variant="outline">Record refund</Submit></div>
              </ActionForm>
            </details>)}
        </Card>

        {can(user, "expenses.view") && (
          <Card title="Costs and profit" action={<span className="text-sm">Profit <b>{money(profit)}</b>{sale > 0 && <span className="text-neutral-500"> · {Math.round((profit / sale) * 100)}%</span>}</span>}>
            {expenses.length === 0 ? <Empty>No costs added yet.</Empty> : (
              <table className="mb-2 w-full"><tbody>{expenses.map((e) => (
                <tr key={e.id}>
                  <td className="td">{label(e.category)}{e.vendor ? ` · ${e.vendor}` : ""}
                    {e.description ? <div className="text-xs text-neutral-500">{e.description}</div> : null}
                    {e.currency ? <div className="text-xs text-neutral-500">{e.currency} {Number(e.orig_amount).toLocaleString("en-US")} × {Number(e.fx_rate)}</div> : null}</td>
                  <td className="td text-xs">{e.paid ? `Paid ${date(e.paid_on)}` : <b>Not paid</b>}</td>
                  <td className="td text-right font-semibold">{money(e.amount)}</td>
                  {can(user, "expenses.edit") && <td className="td whitespace-nowrap text-right">
                    <form action={toggleExpensePaid} className="inline"><input type="hidden" name="id" value={e.id} /><button className={small}>{e.paid ? "Unpaid" : "Paid"}</button></form>{" "}
                    <details className="relative inline-block text-left">
                      <summary className={`${small} cursor-pointer list-none`}>Edit</summary>
                      <div className="absolute right-0 z-10 mt-1 w-80 rounded-lg border border-neutral-300 bg-white p-3 shadow-lg">
                        <ActionForm action={updateExpense} className="grid grid-cols-2 gap-2">
                          <input type="hidden" name="id" value={e.id} />
                          <Field label="Cost type" name="category" id={`ec_${e.id}`} required defaultValue={e.category} options={EXPENSE_CATEGORIES.map((c) => ({ value: c, label: label(c) }))} />
                          <Field label="Vendor" name="vendor_id" id={`ev_${e.id}`} defaultValue={e.vendor_id} options={vendorOptions} />
                          <Field label="Currency" name="currency" id={`ecur_${e.id}`} required defaultValue={e.currency ?? "QAR"} options={CURRENCIES.map((c) => ({ value: c, label: c }))} />
                          <Field label="Amount" name="amount" id={`ea_${e.id}`} type="number" min={0.01} step="0.01" required defaultValue={e.orig_amount ?? e.amount} />
                          <Field label="Rate to QAR (if not QAR)" name="fx_rate" id={`er_${e.id}`} type="number" step="0.000001" defaultValue={e.fx_rate} className="col-span-2" />
                          <Field label="Description" name="description" id={`ed_${e.id}`} defaultValue={e.description} className="col-span-2" />
                          <div className="col-span-2"><Submit variant="outline">Save cost</Submit></div>
                        </ActionForm>
                      </div>
                    </details>{" "}
                    <form action={deleteExpense} className="inline"><input type="hidden" name="id" value={e.id} /><button className={small} aria-label="Remove cost">✕</button></form>
                  </td>}
                </tr>))}
                <tr><td className="td font-semibold">Total cost</td><td className="td" /><td className="td text-right font-bold">{money(b.cost)}</td>{can(user, "expenses.edit") && <td className="td" />}</tr>
              </tbody></table>)}
            <Tip>Profit = {cancelled ? "money kept from the cancelled trip" : "trip price"} ({money(sale)}) minus vendor costs ({money(b.cost)}).</Tip>
            {can(user, "expenses.edit") && (
              <ActionForm action={addExpense} resetOnSuccess className="mt-3 grid grid-cols-3 gap-3 border-t border-neutral-100 pt-4">
                <input type="hidden" name="booking_id" value={b.id} />
                <Field label="Cost type" name="category" id="exp_category" required defaultValue="hotel" options={EXPENSE_CATEGORIES.map((c) => ({ value: c, label: label(c) }))} />
                <Field label="Vendor" name="vendor_id" id="exp_vendor" options={vendorOptions} />
                <Field label="Currency" name="currency" id="exp_currency" required defaultValue="QAR" options={CURRENCIES.map((c) => ({ value: c, label: c }))} />
                <Field label="Amount" name="amount" id="exp_amount" type="number" min={0.01} step="0.01" required />
                <Field label="Rate to QAR (if not QAR)" name="fx_rate" id="exp_rate" type="number" step="0.000001" placeholder="e.g. 3.64 for USD" />
                <Field label="Description" name="description" id="exp_description" placeholder="e.g. 3 nights, 2 rooms" />
                <div className="col-span-3 flex items-end gap-3 text-sm"><label className="flex items-center gap-2"><input type="checkbox" name="paid" /> Already paid to vendor</label><Submit variant="outline">Add cost</Submit></div>
              </ActionForm>)}
          </Card>
        )}

        {manage && (
          <Card title="Correct this booking">
            <details>
              <summary className="cursor-pointer text-sm font-semibold">Edit price, dates, travellers or names</summary>
              <ActionForm action={updateBooking} className="mt-3 grid grid-cols-2 gap-3">
                <input type="hidden" name="booking_id" value={b.id} />
                <Field label="Trip price" name="total_amount" id="bk_total" type="number" min={0} step="0.01" required defaultValue={b.total_amount} />
                <Field label="Travellers (pax)" name="pax" id="bk_pax" type="number" min={1} required defaultValue={b.pax} />
                <Field label="Trip start" name="start_date" id="bk_start" type="date" required defaultValue={b.start_date} />
                <Field label="Trip end" name="end_date" id="bk_end" type="date" defaultValue={b.end_date} />
                <Field label="Destination" name="destination" id="bk_dest" required defaultValue={b.destination} />
                <Field label="Traveller name (if not the customer)" name="traveller_name" id="bk_trav" defaultValue={b.traveller_name} />
                <Field label="Invoice date" name="invoice_date" id="bk_inv" type="date" defaultValue={b.invoice_date} />
                <Field label="Notes" name="notes" id="bk_notes" type="textarea" rows={2} defaultValue={b.notes} className="col-span-2" />
                <div className="col-span-2"><Submit variant="outline">Save changes</Submit></div>
              </ActionForm>
              <Tip>Every change is saved in the activity log with the old and new value.</Tip>
            </details>
            {!cancelled && (
              <details className="mt-4 border-t border-neutral-100 pt-3">
                <summary className="cursor-pointer text-sm font-semibold">Cancel this booking</summary>
                <ActionForm action={cancelBooking} className="mt-3 grid grid-cols-3 gap-3">
                  <input type="hidden" name="booking_id" value={b.id} />
                  <Field label="Reason" name="cancel_reason" id="c_reason" required className="col-span-3" placeholder="e.g. Customer's visa was rejected" />
                  <Field label="Refund now (0 if none)" name="refund_amount" id="c_refund" type="number" min={0} step="0.01" defaultValue={0} />
                  <Field label="Refund by" name="refund_method" id="c_method" defaultValue="cash" options={methodOptions} />
                  <Field label="Reference" name="refund_reference" id="c_ref" />
                  <div className="col-span-3"><Submit variant="outline">Yes, cancel booking #{b.id}</Submit></div>
                </ActionForm>
                <Tip>The customer has paid {money(paid)}. What you don&apos;t refund is kept as cancellation income in Profit and loss.</Tip>
              </details>)}
          </Card>
        )}

        <Card title="Operations for this trip">
          {ops.length === 0 ? <Empty>No tasks yet.</Empty> : ops.map((o) => (
            <div key={o.id} className="flex items-center gap-3 border-b border-neutral-100 py-2.5 text-sm">
              <span className="w-28 text-neutral-500">{date(o.op_date)} {time(o.op_time)}</span>
              <span className={`flex-1 ${o.status === "done" ? "text-neutral-400 line-through" : ""}`}>{label(o.type)} · {o.title}{o.vendor ? ` · ${o.vendor}` : ""}</span>
              <span className="text-xs text-neutral-500">{o.staff ?? ""}</span>
              {can(user, "operations.edit") && <form action={toggleOperation}><input type="hidden" name="id" value={o.id} /><button className={small}>{o.status === "done" ? "Undo" : "Done"}</button></form>}
            </div>))}
          {can(user, "operations.edit") && <ActionForm action={addOperation} resetOnSuccess className="mt-4 grid grid-cols-3 gap-3">
            <input type="hidden" name="booking_id" value={b.id} />
            <Field label="Date" name="op_date" type="date" required defaultValue={b.start_date} />
            <Field label="Time" name="op_time" type="time" />
            <Field label="Type" name="type" required defaultValue="pickup" options={["pickup", "departure", "arrival", "hotel", "visa", "other"].map((t) => ({ value: t, label: label(t) }))} />
            <Field label="Task" name="title" required className="col-span-3" placeholder="e.g. Airport pickup, 2 pax" />
            <Field label="Vendor" name="vendor_id" options={vendorOptions} />
            <Field label="Assigned to" name="assigned_to" options={asOptions(staff)} />
            <div className="flex items-end"><Submit variant="outline">Add task</Submit></div>
          </ActionForm>}
        </Card>
        {can(user, "visas.view") && <VisaList user={user} customerId={Number(b.customer_id)} bookingId={Number(b.id)} />}
        {can(user, "documents.view") && <DocumentList user={user} customerId={Number(b.customer_id)} bookingId={Number(b.id)} title="Documents for this trip" bookingOnly />}
        <Timeline target={{ bookingId: Number(b.id) }} className="xl:col-span-2" />
      </div>
    </>
  );
}
