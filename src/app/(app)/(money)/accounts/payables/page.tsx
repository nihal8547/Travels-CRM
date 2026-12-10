import Link from "next/link";
import { requirePermission, can } from "@/lib/dal";
import { query } from "@/lib/db";
import { date, label, money, todayISO } from "@/lib/format";
import { METHODS } from "@/lib/services/enquiries";
import { Card, Empty, Stat } from "@/components/ui";
import { payVendorCost, setOfficeExpensePaid } from "../actions";

const small = "rounded border border-neutral-300 px-2 py-1 text-xs hover:bg-neutral-100";

export default async function PayablesPage() {
  const user = await requirePermission("accounts.view");
  const edit = can(user, "accounts.edit");
  const today = todayISO();
  const [vendor, office] = await Promise.all([
    query<{ id: string; booking_id: string; destination: string; start_date: string; booking_status: string; category: string; description: string | null; amount: string; vendor: string | null }>(
      `SELECT e.id, e.booking_id, b.destination, b.start_date::text, b.status AS booking_status, e.category, e.description, e.amount, v.name AS vendor
         FROM finance.expenses e JOIN ops.bookings b ON b.id = e.booking_id LEFT JOIN ops.vendors v ON v.id = e.vendor_id
        WHERE NOT e.paid ORDER BY b.start_date, e.id LIMIT 500`),
    query<{ id: string; spent_on: string; category: string; payee: string | null; description: string | null; amount: string; due_on: string | null }>(
      `SELECT id, spent_on::text, category, payee, description, amount, due_on::text FROM finance.office_expenses
        WHERE NOT paid ORDER BY coalesce(due_on, spent_on), id LIMIT 500`),
  ]);
  const vTotal = vendor.reduce((s, r) => s + Number(r.amount), 0);
  const oTotal = office.reduce((s, r) => s + Number(r.amount), 0);
  const overdue = office.filter((o) => o.due_on && o.due_on < today).reduce((s, r) => s + Number(r.amount), 0)
    + vendor.filter((v) => v.start_date < today).reduce((s, r) => s + Number(r.amount), 0);
  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Stat label="Total to pay" value={money(vTotal + oTotal)} />
        <Stat label="Vendors (booking costs)" value={money(vTotal)} note={`${vendor.length} items`} />
        <Stat label="Office bills" value={money(oTotal)} note={`${office.length} items`} />
        <Stat label="Overdue" value={money(overdue)} note="Trip started or due date passed" />
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Vendors (booking costs)">
          {vendor.length === 0 ? <Empty>No unpaid vendor costs.</Empty> : (
            <table className="w-full"><tbody>{vendor.map((v) => (
              <tr key={v.id} className="row-link hover:bg-neutral-50">
                <td className="td"><Link href={`/bookings/${v.booking_id}`} className="row-main font-medium hover:underline">#{v.booking_id} · {v.destination}</Link>
                  <div className="text-xs text-neutral-500">{label(v.category)}{v.vendor ? ` · ${v.vendor}` : ""}{v.description ? ` · ${v.description}` : ""}{v.booking_status === "cancelled" ? " · booking cancelled" : ""}</div></td>
                <td className={`td text-xs ${v.start_date < today ? "font-bold" : ""}`}>Trip {date(v.start_date)}</td>
                <td className="td text-right font-semibold">{money(v.amount)}</td>
                {edit && <td className="td text-right"><form action={payVendorCost}><input type="hidden" name="id" value={v.id} /><button className={small}>Mark paid</button></form></td>}
              </tr>))}</tbody></table>)}
        </Card>
        <Card title="Office bills">
          {office.length === 0 ? <Empty>No unpaid office bills.</Empty> : (
            <table className="w-full"><tbody>{office.map((o) => (
              <tr key={o.id}>
                <td className="td"><span className="font-medium">{label(o.category)}{o.payee ? ` · ${o.payee}` : ""}</span>
                  <div className="text-xs text-neutral-500">{date(o.spent_on)}{o.description ? ` · ${o.description}` : ""}</div></td>
                <td className={`td text-xs ${o.due_on && o.due_on < today ? "font-bold" : ""}`}>{o.due_on ? `${o.due_on < today ? "Overdue" : "Due"} ${date(o.due_on)}` : "No due date"}</td>
                <td className="td text-right font-semibold">{money(o.amount)}</td>
                {edit && <td className="td whitespace-nowrap text-right">
                  <form action={setOfficeExpensePaid} className="inline-flex gap-1">
                    <input type="hidden" name="id" value={o.id} /><input type="hidden" name="paid" value="true" />
                    <select name="method" defaultValue="bank_transfer" className="rounded border border-neutral-300 px-1 text-xs" aria-label="Paid by">{METHODS.map((m) => <option key={m} value={m}>{label(m)}</option>)}</select>
                    <button className={small}>Mark paid</button>
                  </form></td>}
              </tr>))}</tbody></table>)}
        </Card>
      </div>
    </>
  );
}
