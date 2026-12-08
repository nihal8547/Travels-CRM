import Link from "next/link";
import { requirePermission, can } from "@/lib/dal";
import { query, queryOne } from "@/lib/db";
import { date, label, money, todayISO } from "@/lib/format";
import { VISA_STATUSES } from "@/lib/services/visas";
import { Badge, Card, Empty, PageHeader, Stat } from "@/components/ui";
import { PAGE_SIZE, Pager, first, pageFrom } from "@/components/pager";

const VIEWS = [["open", "In progress"], ["expiring", "Expiring in 30 days"], ["approved", "Approved"], ["all", "All"]] as const;

export default async function VisasPage({ searchParams }: PageProps<"/visas">) {
  const user = await requirePermission("visas.view");
  const sp = await searchParams;
  const view = VIEWS.find(([v]) => v === first(sp.view))?.[0] ?? "open";
  const status = VISA_STATUSES.find((s) => s === first(sp.status)) ?? null;
  const q = first(sp.q) ?? null;
  const page = pageFrom(sp.page);
  const today = todayISO();
  const [counts, rows] = await Promise.all([
    queryOne<{ pending: number; submitted: number; expiring: number }>(
      `SELECT count(*) FILTER (WHERE status = 'documents_pending')::int AS pending,
              count(*) FILTER (WHERE status = 'submitted')::int AS submitted,
              count(*) FILTER (WHERE status = 'approved' AND valid_until BETWEEN $1::date AND $1::date + 30)::int AS expiring
         FROM crm.visas`, [today]),
    query<{ id: string; customer_id: string; name: string; traveller: string; country: string; visa_type: string; status: string; applied_on: string | null; valid_until: string | null; fee: string | null; booking_id: string | null; staff: string | null }>(
      `SELECT v.id, v.customer_id, c.name, v.traveller, v.country, v.visa_type, v.status, v.applied_on::text, v.valid_until::text, v.fee, v.booking_id, u.name AS staff
         FROM crm.visas v JOIN crm.customers c ON c.id = v.customer_id LEFT JOIN auth.users u ON u.id = v.assigned_to
        WHERE CASE $1
                WHEN 'open' THEN v.status IN ('documents_pending','submitted')
                WHEN 'expiring' THEN v.status = 'approved' AND v.valid_until BETWEEN $2::date AND $2::date + 30
                WHEN 'approved' THEN v.status = 'approved'
                ELSE true END
          AND ($3::text IS NULL OR v.status = $3)
          AND ($4::text IS NULL OR v.traveller ILIKE '%' || $4 || '%' OR c.name ILIKE '%' || $4 || '%' OR c.phone ILIKE '%' || $4 || '%' OR v.country ILIKE '%' || $4 || '%')
        ORDER BY CASE WHEN $1 = 'expiring' THEN v.valid_until END, v.updated_at DESC
        LIMIT $5 OFFSET $6`,
      [view, today, status, q, PAGE_SIZE + 1, (page - 1) * PAGE_SIZE]),
  ]);
  return (
    <>
      <PageHeader title="Visas" subtitle="Visa applications, documents and expiry for every traveller"
        action={can(user, "visas.edit") ? <Link href="/visas/new" className="btn">+ New visa</Link> : undefined} />
      <div className="mb-4 grid grid-cols-3 gap-4">
        <Stat label="Documents pending" value={counts?.pending ?? 0} />
        <Stat label="Submitted, waiting" value={counts?.submitted ?? 0} />
        <Stat label="Expiring in 30 days" value={counts?.expiring ?? 0} />
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {VIEWS.map(([v, t]) => (
          <Link key={v} href={`/visas?view=${v}`} className={view === v ? "btn !py-1.5" : "btn-outline !py-1.5"}>{t}</Link>))}
        <form className="ml-auto flex gap-2">
          <input type="hidden" name="view" value={view} />
          <select name="status" defaultValue={status ?? ""} className="input w-44" aria-label="Status">
            <option value="">Any status</option>
            {VISA_STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
          </select>
          <input name="q" defaultValue={q ?? ""} placeholder="Traveller, phone, country…" className="input w-60" aria-label="Search" />
          <button className="btn-outline">Search</button>
        </form>
      </div>
      <Card>
        {rows.length === 0 ? <Empty>No visas here.</Empty> : (
          <table className="w-full">
            <thead><tr><th className="th">Traveller</th><th className="th">Country</th><th className="th">Type</th><th className="th">Applied</th><th className="th">Valid until</th><th className="th">Fee</th><th className="th">Handled by</th><th className="th">Status</th></tr></thead>
            <tbody>{rows.slice(0, PAGE_SIZE).map((v) => (
              <tr key={v.id} className="hover:bg-neutral-50">
                <td className="td"><Link href={`/visas/${v.id}`} className="font-semibold hover:underline">{v.traveller}</Link>
                  <div className="text-xs text-neutral-500">{v.name}{v.booking_id ? ` · booking #${v.booking_id}` : ""}</div></td>
                <td className="td">{v.country}</td><td className="td">{label(v.visa_type)}</td><td className="td">{date(v.applied_on)}</td>
                <td className={`td ${v.status === "approved" && v.valid_until && v.valid_until <= today ? "font-bold" : ""}`}>{date(v.valid_until)}</td>
                <td className="td">{v.fee ? money(v.fee) : "-"}</td><td className="td">{v.staff ?? "-"}</td><td className="td"><Badge value={v.status} /></td>
              </tr>))}</tbody>
          </table>)}
      </Card>
      <Pager page={page} hasNext={rows.length > PAGE_SIZE} params={{ view, status: status ?? undefined, q: q ?? undefined }} />
    </>
  );
}
