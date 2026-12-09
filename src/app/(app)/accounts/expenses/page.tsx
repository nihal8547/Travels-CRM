import { requirePermission, can } from "@/lib/dal";
import { query } from "@/lib/db";
import { date, label, money } from "@/lib/format";
import { monthRange } from "@/lib/range";
import { OFFICE_CATEGORIES } from "@/lib/services/accounts";
import { METHODS } from "@/lib/services/enquiries";
import { ActionForm, Submit } from "@/components/action-form";
import { Field } from "@/components/field";
import { Card, Empty } from "@/components/ui";
import { RangeForm } from "@/components/range-form";
import { PAGE_SIZE, Pager, first, pageFrom } from "@/components/pager";
import { addOfficeExpense, deleteOfficeExpense, setOfficeExpensePaid } from "../actions";

const small = "rounded border border-neutral-300 px-2 py-1 text-xs hover:bg-neutral-100";

export default async function OfficeExpensesPage({ searchParams }: PageProps<"/accounts/expenses">) {
  const user = await requirePermission("accounts.view");
  const sp = await searchParams;
  const { from, to, today } = monthRange(sp);
  const category = OFFICE_CATEGORIES.find((c) => c === first(sp.category)) ?? null;
  const status = first(sp.status) === "unpaid" ? "unpaid" : first(sp.status) === "paid" ? "paid" : null;
  const page = pageFrom(sp.page);
  const edit = can(user, "accounts.edit");
  const rows = await query<{ id: string; spent_on: string; category: string; payee: string | null; description: string | null; amount: string; due_on: string | null; paid: boolean; paid_on: string | null; method: string | null; reference: string | null; staff: string | null; total: string; unpaid: string; n: number }>(
    `SELECT o.id, o.spent_on::text, o.category, o.payee, o.description, o.amount, o.due_on::text, o.paid, o.paid_on::text, o.method, o.reference, u.name AS staff,
            sum(o.amount) OVER () AS total, sum(o.amount) FILTER (WHERE NOT o.paid) OVER () AS unpaid, count(*) OVER ()::int AS n
       FROM finance.office_expenses o LEFT JOIN auth.users u ON u.id = o.created_by
      WHERE o.spent_on BETWEEN $1 AND $2 AND ($3::text IS NULL OR o.category = $3)
        AND ($4::text IS NULL OR o.paid = ($4 = 'paid'))
      ORDER BY o.spent_on DESC, o.id DESC LIMIT $5 OFFSET $6`,
    [from, to, category, status, PAGE_SIZE + 1, (page - 1) * PAGE_SIZE]);
  const t = rows[0];
  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
      <div>
        <div className="mb-4">
          <RangeForm from={from} to={to} extra={<>
            <div><label className="lbl" htmlFor="f_category">Category</label>
              <select id="f_category" name="category" defaultValue={category ?? ""} className="input w-40"><option value="">All</option>{OFFICE_CATEGORIES.map((c) => <option key={c} value={c}>{label(c)}</option>)}</select></div>
            <div><label className="lbl" htmlFor="f_status">Status</label>
              <select id="f_status" name="status" defaultValue={status ?? ""} className="input w-32"><option value="">All</option><option value="paid">Paid</option><option value="unpaid">Not paid</option></select></div>
          </>} />
        </div>
        <Card title={`Office expenses · ${money(t?.total ?? 0)}`} action={<span className="text-xs text-neutral-500">{t?.n ?? 0} items · {money(t?.unpaid ?? 0)} not paid</span>}>
          {rows.length === 0 ? <Empty>No office expenses in this period.</Empty> : (
            <table className="w-full">
              <thead><tr><th className="th">Date</th><th className="th">Category</th><th className="th">Paid to / details</th><th className="th">Status</th><th className="th text-right">Amount</th>{edit && <th className="th" />}</tr></thead>
              <tbody>{rows.slice(0, PAGE_SIZE).map((e) => (
                <tr key={e.id}>
                  <td className="td whitespace-nowrap">{date(e.spent_on)}</td>
                  <td className="td">{label(e.category)}</td>
                  <td className="td">{e.payee ?? "-"}{e.description && <div className="text-xs text-neutral-500">{e.description}</div>}</td>
                  <td className="td text-xs">{e.paid ? `Paid ${date(e.paid_on)} · ${label(e.method)}${e.reference ? ` · ${e.reference}` : ""}`
                    : <b>{e.due_on ? (e.due_on < today ? `Overdue since ${date(e.due_on)}` : `Due ${date(e.due_on)}`) : "Not paid"}</b>}</td>
                  <td className="td text-right font-semibold">{money(e.amount)}</td>
                  {edit && <td className="td whitespace-nowrap text-right">
                    <form action={setOfficeExpensePaid} className="inline-flex gap-1">
                      <input type="hidden" name="id" value={e.id} />
                      <input type="hidden" name="paid" value={e.paid ? "false" : "true"} />
                      {!e.paid && <select name="method" defaultValue="bank_transfer" className="rounded border border-neutral-300 px-1 text-xs" aria-label="Paid by">{METHODS.map((m) => <option key={m} value={m}>{label(m)}</option>)}</select>}
                      <button className={small}>{e.paid ? "Unpaid" : "Mark paid"}</button>
                    </form>{" "}
                    <form action={deleteOfficeExpense} className="inline"><input type="hidden" name="id" value={e.id} /><button className={small} aria-label="Delete expense">✕</button></form>
                  </td>}
                </tr>))}</tbody>
            </table>)}
        </Card>
        <Pager page={page} hasNext={rows.length > PAGE_SIZE} params={{ from, to, category: category ?? undefined, status: status ?? undefined }} />
      </div>
      {edit && (
        <Card title="Add an expense" className="h-fit">
          <ActionForm action={addOfficeExpense} resetOnSuccess className="grid grid-cols-2 gap-3">
            <Field label="Date" name="spent_on" type="date" required defaultValue={today} />
            <Field label="Category" name="category" required defaultValue="rent" options={OFFICE_CATEGORIES.map((c) => ({ value: c, label: label(c) }))} />
            <Field label="Amount" name="amount" type="number" min={0.01} step="0.01" required className="col-span-2" />
            <Field label="Paid to" name="payee" placeholder="e.g. Landlord, Ooredoo" className="col-span-2" />
            <Field label="Details" name="description" placeholder="e.g. December office rent" className="col-span-2" />
            <label className="col-span-2 flex items-center gap-2 text-sm"><input type="checkbox" name="paid" /> Already paid (leave empty for a bill to pay later)</label>
            <Field label="Paid by" name="method" defaultValue="bank_transfer" options={METHODS.map((m) => ({ value: m, label: label(m) }))} />
            <Field label="Due date (if not paid)" name="due_on" type="date" />
            <Field label="Reference" name="reference" className="col-span-2" />
            <div className="col-span-2"><Submit>Save expense</Submit></div>
          </ActionForm>
        </Card>
      )}
    </div>
  );
}
