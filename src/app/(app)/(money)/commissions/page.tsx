import { requireUser, can } from "@/lib/dal";
import { redirect } from "next/navigation";
import { query } from "@/lib/db";
import { getConfig } from "@/lib/config";
import { money, todayISO } from "@/lib/format";
import { ActionForm, Submit } from "@/components/action-form";
import { Card, Empty, PageHeader, Stat } from "@/components/ui";
import { first } from "@/components/pager";
import { saveCommissionBase, saveStaffCommission } from "./actions";

type Row = { id: string; name: string; active: boolean; commission_rate: string; target: string | null; bookings: number; sales: string; cost: string };

export default async function CommissionsPage({ searchParams }: PageProps<"/commissions">) {
  const user = await requireUser();
  const manage = can(user, "commissions.manage");
  if (!manage && !can(user, "commissions.view")) redirect("/no-access");
  const sp = await searchParams;
  const m = first(sp.month);
  const month = m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : todayISO().slice(0, 7);
  const [rows, cfg] = await Promise.all([
    // A booking counts for the staff member handling its enquiry (or who created it),
    // in the month it was sold. Cancelled bookings do not count.
    query<Row>(
      `WITH sold AS (
         SELECT coalesce(e.assigned_to, b.created_by) AS user_id, b.total_amount,
                coalesce((SELECT sum(amount) FROM finance.expenses x WHERE x.booking_id = b.id), 0) AS cost
           FROM ops.bookings b LEFT JOIN crm.enquiries e ON e.id = b.enquiry_id
          WHERE b.status <> 'cancelled' AND b.created_at >= $1::date AND b.created_at < $1::date + interval '1 month')
       SELECT u.id, u.name, u.active, u.commission_rate, t.target_amount AS target,
              count(s.user_id)::int AS bookings, coalesce(sum(s.total_amount),0) AS sales, coalesce(sum(s.cost),0) AS cost
         FROM auth.users u
         LEFT JOIN sold s ON s.user_id = u.id
         LEFT JOIN finance.staff_targets t ON t.user_id = u.id AND t.month = $1::date
        WHERE ($2 OR u.id = $3) AND (u.active OR s.user_id IS NOT NULL)
        GROUP BY u.id, t.target_amount
        ORDER BY coalesce(sum(s.total_amount),0) DESC, u.name`,
      [`${month}-01`, manage, user.id]),
    getConfig(["commission_base"]),
  ]);
  const base = cfg.commission_base === "sales" ? "sales" : "profit";
  const calc = (r: Row) => {
    const amount = base === "sales" ? Number(r.sales) : Number(r.sales) - Number(r.cost);
    return Math.max(0, amount) * Number(r.commission_rate) / 100;
  };
  const totalCommission = rows.reduce((s, r) => s + calc(r), 0);
  const totalSales = rows.reduce((s, r) => s + Number(r.sales), 0);

  return (
    <>
      <PageHeader sub title="Commissions & Targets" subtitle={`Commission is ${base === "sales" ? "a percentage of sales" : "a percentage of profit (sale minus costs)"} on bookings sold in the month`} action={
        <form className="flex flex-wrap items-end gap-2">
          <div><label className="lbl" htmlFor="month">Month</label><input id="month" name="month" type="month" defaultValue={month} className="input" /></div>
          <button className="btn-outline">Show</button>
        </form>} />
      <div className="mb-4 grid grid-cols-3 gap-4">
        <Stat label={manage ? "Team sales" : "My sales"} value={money(totalSales)} />
        <Stat label={manage ? "Total commission" : "My commission"} value={money(totalCommission)} />
        <Stat label="Month" value={new Date(`${month}-01T00:00:00`).toLocaleDateString("en-GB", { month: "long", year: "numeric" })} />
      </div>
      <Card title={manage ? "Staff" : "My numbers"}>
        {rows.length === 0 ? <Empty>No staff found.</Empty> : (
          <table className="w-full">
            <thead><tr><th className="th">Staff</th><th className="th text-right">Bookings</th><th className="th text-right">Sales</th><th className="th text-right">Profit</th><th className="th text-right">Target</th><th className="th">Progress</th><th className="th text-right">Rate</th><th className="th text-right">Commission</th>{manage && <th className="th">Set rate and target</th>}</tr></thead>
            <tbody>{rows.map((r) => {
              const target = r.target ? Number(r.target) : 0;
              const progress = target > 0 ? Math.min(100, Math.round((Number(r.sales) / target) * 100)) : null;
              return (
                <tr key={r.id} className="align-middle">
                  <td className="td font-semibold">{r.name}{!r.active && <span className="ml-1 text-xs font-normal text-neutral-400">(disabled)</span>}</td>
                  <td className="td text-right">{r.bookings}</td>
                  <td className="td text-right">{money(r.sales)}</td>
                  <td className="td text-right">{money(Number(r.sales) - Number(r.cost))}</td>
                  <td className="td text-right">{target > 0 ? money(target) : "-"}</td>
                  <td className="td w-36">{progress === null ? <span className="text-xs text-neutral-400">no target</span> : (
                    <div className="flex items-center gap-2"><div className="h-2 flex-1 rounded-full bg-neutral-100"><div className="h-2 rounded-full bg-neutral-950" style={{ width: `${progress}%` }} /></div><span className="text-xs">{progress}%</span></div>)}</td>
                  <td className="td text-right">{Number(r.commission_rate)}%</td>
                  <td className="td text-right font-bold">{money(calc(r))}</td>
                  {manage && <td className="td">{Number(r.id) === user.id ? <span className="text-xs text-neutral-400">set by another manager</span> : (
                    <ActionForm action={saveStaffCommission} className="flex items-center gap-2">
                      <input type="hidden" name="user_id" value={r.id} />
                      <input type="hidden" name="month" value={month} />
                      <input name="commission_rate" type="number" min={0} max={100} step="0.1" defaultValue={Number(r.commission_rate)} className="input !w-20" aria-label={`Commission % for ${r.name}`} />
                      <input name="target_amount" type="number" min={0} step="1" defaultValue={r.target ? Number(r.target) : ""} placeholder="Target" className="input !w-28" aria-label={`Target for ${r.name}`} />
                      <Submit variant="outline">Save</Submit>
                    </ActionForm>)}</td>}
                </tr>);
            })}</tbody>
          </table>)}
      </Card>
      {manage && (
        <Card title="How commission is worked out" className="mt-4 max-w-xl">
          <ActionForm action={saveCommissionBase} className="flex items-end gap-3">
            <div className="flex-1"><label className="lbl" htmlFor="commission_base">Pay commission on</label>
              <select id="commission_base" name="commission_base" defaultValue={base} className="input">
                <option value="profit">Profit (sale minus vendor costs)</option>
                <option value="sales">Sales (full booking amount)</option>
              </select></div>
            <Submit variant="outline">Save</Submit>
          </ActionForm>
        </Card>
      )}
    </>
  );
}
